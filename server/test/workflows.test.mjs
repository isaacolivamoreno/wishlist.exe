import { test } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../app.mjs";
import { openStore } from "../store.mjs";
import { defaultItem, defaultProfile, defaultTheme } from "../../shared/model.js";
import { suggestPinTheme, giftCategory, parsePinLink } from "../../shared/pinterest.js";

async function setup(fn, options = {}) {
  const db = openStore(":memory:");
  const app = createApp({ db, serveDist: false, limits: false, ...options });
  const server = await new Promise((resolve, reject) => { const s = app.listen(0, "127.0.0.1", error => error ? reject(error) : resolve(s)); });
  const base = "http://127.0.0.1:" + server.address().port;
  const client = () => {
    const cookies = new Map();
    return async (path, method = "GET", body, { origin = "http://localhost:5173", redirect = "follow" } = {}) => {
      const response = await fetch(base + "/api" + path, {
        method, redirect,
        headers: { Origin: origin, Cookie: [...cookies.entries()].map(([k,v])=>k+"="+v).join("; "), ...(body===undefined?{}:{"Content-Type":"application/json"}) },
        ...(body===undefined?{}:{body:JSON.stringify(body)}),
      });
      for (const raw of response.headers.getSetCookie()) {
        const [entry] = raw.split(";");
        const index = entry.indexOf("=");
        cookies.set(entry.slice(0,index),entry.slice(index+1));
      }
      return { status:response.status, body:await response.json().catch(()=>({})), headers:response.headers };
    };
  };
  try { await fn(client,db); }
  finally { await new Promise(resolve=>server.close(resolve)); db.close(); }
}

test("public claims are anonymous, exclusive, reversible and hidden from both owner and voluntary surprise view", async () => setup(async client => {
  const owner=client(), alice=client(), bob=client();
  const register=await owner("/auth/register","POST",{displayName:"Maya",slug:"maya",password:"My strong pass 123"});
  assert.equal(register.status,201);
  assert.equal(register.body.list.published,false);
  const draft=await alice("/lists/maya");
  assert.equal(draft.status,404);
  const add=await owner("/me/items","POST",{...defaultItem,name:"Coffee grinder",category:"Food & drink",price:35});
  assert.equal(add.status,201);
  const id=add.body.item.id;
  assert.equal((await owner("/me","PATCH",{published:true})).status,200);
  assert.equal((await alice("/lists/maya")).body.list.items[0].claimed,false);
  assert.equal((await alice("/lists/maya/claims/"+id,"POST")).body.claimedByYou,true);
  assert.equal((await bob("/lists/maya/claims/"+id,"POST")).status,409);
  assert.equal((await bob("/lists/maya/claims/"+id,"DELETE")).status,403);
  const publicGift=(await bob("/lists/maya")).body.list.items[0];
  assert.equal(publicGift.claimed,true);
  assert.equal(publicGift.claimedByYou,false);
  for(const data of [(await owner("/me")).body,(await owner("/lists/maya")).body,(await bob("/lists/maya?surprise=1")).body]){
    assert.equal("claimed" in data.list.items[0],false);
    assert.equal("claimedByYou" in data.list.items[0],false);
  }
  assert.equal((await owner("/lists/maya/claims/"+id,"POST")).status,403);
  assert.equal((await alice("/lists/maya/claims/"+id,"DELETE")).status,200);
  assert.equal((await bob("/lists/maya")).body.list.items[0].claimed,false);
  assert.equal((await owner("/me","PATCH",{published:false})).status,200);
  assert.equal((await alice("/lists/maya")).status,404);
}));

test("group links work for guests, guest editing is session-protected, and upgrade retains the same wishlist across groups", async () => setup(async client => {
  const creator=client(), member=client(), visitor=client();
  const create=await creator("/groups","POST",{name:"Oliva family",firstName:"Isaac",lastName:"Oliva"});
  assert.equal(create.status,201);
  assert.equal(create.body.list.guest,true);
  assert.equal(create.body.group.handle,"oliva-family");
  const join=await member("/groups/oliva-family/join","POST",{firstName:"Maya",lastName:"Johnson"});
  assert.equal(join.status,200);
  assert.equal(join.body.list.guest,true);
  const oldSlug=join.body.list.slug;
  const gift=await member("/me/items","POST",{...defaultItem,name:"A journal",budget:"low"});
  assert.equal(gift.status,201);
  const members=(await visitor("/groups/oliva-family")).body.group.members;
  assert.deepEqual(members.map(value=>value.firstName),["Isaac","Maya"]);
  assert.equal((await visitor("/me/items","POST",{...defaultItem,name:"Tamper"})).status,401);
  assert.equal((await visitor("/groups/oliva-family/join","POST",{firstName:"Maya",lastName:"Johnson"})).status,409);
  assert.equal((await visitor("/lists/"+oldSlug+"/claims/"+gift.body.item.id,"POST")).status,200);
  const other=await member("/groups","POST",{name:"School friends",firstName:"Maya",lastName:"Johnson"});
  assert.equal(other.status,409);
  assert.equal((await member("/auth/upgrade","POST",{slug:"maya-johnson",password:"seven77"})).status,400);
  const upgrade=await member("/auth/upgrade","POST",{slug:"maya-johnson",password:"eight888"});
  assert.equal(upgrade.status,200);
  assert.equal(upgrade.body.list.guest,false);
  assert.equal(upgrade.body.list.items[0].name,"A journal");
  assert.equal((await visitor("/groups/oliva-family")).body.group.members[1].slug,"maya-johnson");
  const newGroup=await member("/groups","POST",{name:"School friends",firstName:"Maya",lastName:"Johnson"});
  assert.equal(newGroup.status,201);
  assert.equal((await member("/me/groups")).body.groups.length,2);
  assert.equal((await visitor("/lists/maya-johnson")).body.list.items[0].claimed,true);
}));

test("account recovery, cross-owner editing, CSRF protection and validated profile colors",async()=>setup(async client=>{
  const a=client(), b=client();
  assert.equal((await a("/auth/register","POST",{displayName:"A",slug:"alex",password:"seven77"})).status,400);
  const created=await a("/auth/register","POST",{displayName:"A",slug:"alex",password:"eight888"});
  assert.equal(created.status,201);
  assert.equal((await client()("/auth/login","POST",{slug:"alex",password:"eight888"})).status,200);
  const second=await b("/auth/register","POST",{displayName:"B",slug:"blake",password:"another strong password"});
  assert.equal(second.status,201);
  const added=await a("/me/items","POST",{...defaultItem,name:"An item"});
  assert.equal((await b("/me/items/"+added.body.item.id,"DELETE")).status,404);
  assert.equal((await a("/me","PATCH",{theme:{...defaultTheme,accent:"url(http://example.test)"}})).status,400);
  assert.equal((await a("/me","PATCH",{published:true},{origin:"https://evil.example"})).status,403);
  assert.equal((await b("/auth/recover","POST",{slug:"alex",recoveryCode:created.body.recoveryCode,password:"seven77"})).status,400);
  const reset=await b("/auth/recover","POST",{slug:"alex",recoveryCode:created.body.recoveryCode,password:"newpass8"});
  assert.equal(reset.status,200);
  assert.equal((await client()("/auth/login","POST",{slug:"alex",password:"newpass8"})).status,200);
  assert.equal((await a("/me")).status,401);
  assert.equal((await b("/auth/recover","POST",{slug:"alex",recoveryCode:created.body.recoveryCode,password:"third strong password"})).status,401);
}));

test("Pinterest beta manual links, public pin picker, theme suggestions and OAuth flow with mocked provider",async()=>{
  const mocked=async (url,options)=>{
    if(url.endsWith("/oauth/token")) return Response.json({access_token:"mock-token",expires_in:3600});
    if(url.includes("/boards?")) return Response.json({items:[{id:"10",name:"Cozy style",privacy:"PUBLIC"},{id:"11",name:"Private",privacy:"SECRET"}],bookmark:null});
    if(url.endsWith("/boards/10")) return Response.json({id:"10",privacy:"PUBLIC"});
    if(url.includes("/boards/10/pins?")) return Response.json({items:[{id:"12345",title:"Silver jewelry",description:"Little silver earrings",dominant_color:"#6b7650",media:{images:{"600x":{url:"https://i.pinimg.com/test.jpg"}}}}]});
    throw new Error("Unexpected test request");
  };
  await setup(async client=>{
    const owner=client(), outsider=client();
    await owner("/auth/register","POST",{displayName:"Maya",slug:"maya",password:"a strong password"});
    const status=await owner("/pinterest/status");
    assert.equal(status.body.enabled,true);
    assert.equal(status.body.importEnabled,true);
    const connect=await owner("/pinterest/connect","POST");
    const state=new URL(connect.body.url).searchParams.get("state");
    const callback=await owner("/pinterest/callback?code=fake&state="+state,"GET",undefined,{redirect:"manual"});
    assert.equal(callback.status,303);
    assert.equal(callback.headers.get("location"),"/studio?pinterest=connected");
    assert.equal((await outsider("/pinterest/boards")).status,401);
    const boards=(await owner("/pinterest/boards")).body.boards;
    assert.equal(boards.length,1);
    const pins=(await owner("/pinterest/boards/10/pins")).body.pins;
    assert.equal(pins.length,1);
    assert.equal(giftCategory(pins[0]),"Clothing & style");
    assert.ok(suggestPinTheme(pins,defaultTheme));
    const pin={id:pins[0].id,image:pins[0].image,color:pins[0].color};
    const list=await owner("/me","PATCH",{profile:{...defaultProfile,displayName:"Maya",mood:[{pin,caption:"Silver jewelry"}]},theme:suggestPinTheme(pins,defaultTheme)});
    assert.equal(list.status,200);
    assert.equal(list.body.list.profile.mood[0].pin.id,"12345");
    const item=await owner("/me/items","POST",{...defaultItem,name:"Silver earrings",pin});
    assert.equal(item.status,201);
    assert.equal(item.body.item.pin.id,"12345");
    assert.equal((await owner("/pinterest/disconnect","POST")).status,200);
    assert.equal((await owner("/pinterest/boards")).status,401);
    assert.deepEqual(parsePinLink("https://www.pinterest.com/pin/12345/"),{id:"12345",image:"",color:""});
  },{pinterestConfig:{clientId:"test",clientSecret:"test",importApproved:true},pinterestFetch:mocked});
});

test("Pinterest trial browsing permits manual references but requires approval for stored Pin metadata", async () => setup(async client => {
  const owner = client();
  await owner("/auth/register", "POST", { displayName: "Irene", slug: "irene", password: "a strong password" });
  const status = await owner("/pinterest/status");
  assert.equal(status.body.enabled, true);
  assert.equal(status.body.importEnabled, false);
  const pin = parsePinLink("https://www.pinterest.com/pin/12345/");
  const manual = await owner("/me/items", "POST", { ...defaultItem, name: "A gift idea", pin });
  assert.equal(manual.status, 201);
  const imported = { ...pin, image: "https://i.pinimg.com/test.jpg", color: "#63623c" };
  assert.equal((await owner("/me/items", "POST", { ...defaultItem, name: "Imported gift", pin: imported })).status, 403);
  assert.equal((await owner("/me/items/" + manual.body.item.id, "PATCH", { ...manual.body.item, pin: imported })).status, 403);
  const profile = { ...defaultProfile, displayName: "Irene", mood: [{ pin, caption: "Inspiration" }] };
  assert.equal((await owner("/me", "PATCH", { profile })).status, 200);
  assert.equal((await owner("/me", "PATCH", { profile: { ...profile, mood: [{ pin: imported, caption: "Inspiration" }] } })).status, 403);
}, { pinterestConfig: { clientId: "test", clientSecret: "test", importApproved: false } }));

test("product previews reject private and reserved addresses and extract real metadata", async () => {
  const { publicIPv4, extractProduct } = await import("../product.mjs");
  for (const address of ["127.0.0.1","10.1.2.3","192.168.1.4","169.254.169.254","172.16.3.4","100.64.0.1","198.18.0.1","203.0.113.5","224.0.0.1"]) assert.equal(publicIPv4(address),false);
  assert.equal(publicIPv4("8.8.8.8"),true);
  const result = extractProduct('<meta property="og:title" content="A ceramic mug"><meta property="og:site_name" content="Example shop"><meta property="product:price:amount" content="25"><meta property="product:price:currency" content="USD"><meta property="og:image" content="/cup.jpg">',"https://example.com/products/cup");
  assert.deepEqual(result,{name:"A ceramic mug",store:"Example shop",price:25,currency:"USD",image:"https://example.com/cup.jpg",url:"https://example.com/products/cup"});
});

test("music preferences support a public Discogs link, custom colors and headline font",async()=>setup(async client=>{
  const owner=client(), guest=client();
  await owner("/auth/register","POST",{displayName:"Maya",slug:"maya",password:"a secure password"});
  const result=await owner("/me","PATCH",{published:true,profile:{...defaultProfile,displayName:"Maya",hobbies:["Music"],discogs:"https://www.discogs.com/user/maya",favoriteColors:["#63623c","#84969e"]},theme:{...defaultTheme,font:"mono"}});
  assert.equal(result.status,200);
  assert.equal((await guest("/lists/maya")).body.list.profile.discogs,"https://www.discogs.com/user/maya");
  assert.equal(result.body.list.theme.font,"mono");
  assert.deepEqual(result.body.list.profile.favoriteColors,["#63623c","#84969e"]);
  assert.equal((await owner("/me","PATCH",{profile:{...result.body.list.profile,discogs:"https://example.com"}})).status,400);
}));
