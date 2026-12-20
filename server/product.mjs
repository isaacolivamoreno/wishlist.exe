import { lookup } from "node:dns/promises";
import https from "node:https";
import { checkServerIdentity } from "node:tls";
import { HttpError } from "./validation.mjs";

const blocked = [
  ["0.0.0.0",8],["10.0.0.0",8],["100.64.0.0",10],["127.0.0.0",8],
  ["169.254.0.0",16],["172.16.0.0",12],["192.0.0.0",24],["192.0.2.0",24],
  ["192.88.99.0",24],["192.168.0.0",16],["198.18.0.0",15],["198.51.100.0",24],
  ["203.0.113.0",24],["224.0.0.0",4],["240.0.0.0",4],
];
function integer(ip) { return ip.split(".").reduce((value, part) => ((value << 8) | Number(part)) >>> 0,0); }
export function publicIPv4(ip) {
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip) || ip.split(".").some(part=>Number(part)>255)) return false;
  const value = integer(ip);
  return !blocked.some(([base,bits]) => (value >>> (32-bits)) === (integer(base) >>> (32-bits)));
}
function target(raw) {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password || url.port || !url.hostname.includes(".") || /^\d+(\.\d+){3}$/.test(url.hostname) || url.hostname.endsWith(".local")) throw new Error();
    return url;
  } catch { throw new HttpError(400,"Use a public HTTPS product link."); }
}
async function resolvePublic(url) {
  const records = await lookup(url.hostname,{family:4,all:true});
  if (!records.length || records.some(record=>!publicIPv4(record.address))) throw new HttpError(400,"That product link is not publicly accessible.");
  return records[0].address;
}
async function request(url,maxBytes,signal) {
  const ip=await resolvePublic(url);
  if(signal.aborted)throw new Error("Timed out");
  return new Promise((resolve,reject)=>{
    // Connect to the exact validated address, preserving the original TLS
    // hostname. Each redirect will be resolved and validated independently.
    const req=https.request({hostname:ip,port:443,servername:url.hostname,checkServerIdentity:(_host,cert)=>checkServerIdentity(url.hostname,cert),path:url.pathname+url.search,method:"GET",signal,headers:{Host:url.hostname,"User-Agent":"Wishlist product preview/1.0",Accept:"text/html,image/*;q=0.8","Accept-Encoding":"identity"}},res=>{
      const chunks=[];let bytes=0;let finished=false;
      const done=()=>{if(finished)return;finished=true;resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks)});};
      res.on("data",chunk=>{if(finished)return; const room=maxBytes-bytes; if(room<=0){done();res.destroy();return;}chunks.push(chunk.subarray(0,room));bytes+=Math.min(chunk.length,room);if(bytes>=maxBytes){done();res.destroy();}});
      res.on("end",done);res.on("error",err=>{if(!finished)reject(err);});
      if(res.statusCode>=300&&res.statusCode<400){done();res.destroy();}
    });
    req.on("error",reject);req.end();
  });
}
export async function readPublic(raw,maxBytes=750000) {
  let url=target(raw);
  const signal=AbortSignal.timeout(7000);
  for(let i=0;i<4;i++){
    const result=await request(url,maxBytes,signal);
    if([301,302,303,307,308].includes(result.status)){
      if(typeof result.headers.location!=="string")throw new Error("Invalid redirect");
      url=target(new URL(result.headers.location,url).href);continue;
    }
    if(result.status!==200)throw new Error("Page unavailable");
    return {...result,url:url.href};
  }
  throw new Error("Too many redirects");
}
function decode(value="") {
  return String(value).replace(/&amp;/g,"&").replace(/&quot;/g,'"').replace(/&#39;|&apos;/g,"'").replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&nbsp;/g," ").replace(/\s+/g," ").trim();
}
export function extractProduct(html, pageUrl) {
  const meta=new Map();
  for(const match of html.matchAll(/<meta\b[^>]*>/gi)){
    const attrs={};
    for(const attr of match[0].matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) attrs[attr[1].toLowerCase()]=attr[2]??attr[3]??attr[4]??"";
    const name=(attrs.property||attrs.name||attrs.itemprop||"").toLowerCase();
    if(name&&attrs.content&&!meta.has(name))meta.set(name,attrs.content);
  }
  let product={};
  function find(value,depth=0){
    if(!value||typeof value!=="object"||depth>10)return;
    if(Array.isArray(value)){value.forEach(entry=>find(entry,depth+1));return;}
    if((Array.isArray(value["@type"])?value["@type"]:[value["@type"]]).some(type=>String(type).toLowerCase()==="product")){if(!product.name)product=value;}
    for(const key of ["@graph","mainEntity","itemListElement","hasVariant"])find(value[key],depth+1);
  }
  for(const match of html.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)){
    try{find(JSON.parse(match[1]));}catch{}
  }
  const offer=Array.isArray(product.offers)?product.offers[0]:product.offers||{};
  const amount=meta.get("product:price:amount")||meta.get("og:price:amount")||offer.price||offer.lowPrice;
  const price=Number(String(amount??"").replace(/,/g,""));
  const currency=decode(meta.get("product:price:currency")||offer.priceCurrency||"").toUpperCase();
  let image=meta.get("og:image:secure_url")||meta.get("og:image")||meta.get("twitter:image")||product.image;
  if(Array.isArray(image))image=image[0];
  if(image&&typeof image==="object")image=image.url;
  try{image=image?target(new URL(decode(image),pageUrl).href).href:"";}catch{image="";}
  return {
    name:decode(meta.get("og:title")||product.name||meta.get("twitter:title")||html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]||"").slice(0,120),
    store:decode(meta.get("og:site_name")||new URL(pageUrl).hostname.replace(/^www\./,"")).slice(0,80),
    price:amount!==undefined&&amount!==""&&Number.isFinite(price)&&price>=0?price:null,
    currency:/^[A-Z]{3}$/.test(currency)?currency:"",
    image, url:pageUrl,
  };
}
export async function previewProduct(url){
  try{
    const page=await readPublic(url,1200000);
    if(!/text\/html|application\/xhtml/i.test(String(page.headers["content-type"]||"")))throw new Error("Not an HTML page");
    const product=extractProduct(page.body.toString("utf8"),page.url);
    if(!product.name)throw new Error("No product name");
    return product;
  }catch(err){if(err instanceof HttpError)throw err;throw new HttpError(422,"This shop did not share its product details. You can add them manually.");}
}
