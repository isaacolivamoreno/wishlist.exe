import { test } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../app.mjs";
import { openStore } from "../store.mjs";
import { defaultItem, defaultProfile, defaultTheme, quickGiftSuggestions } from "../../shared/model.js";
import { suggestPinTheme, giftCategory, giftSuggestion, pinColors, parsePinLink } from "../../shared/pinterest.js";
import sharp from "sharp";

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

test("personal drafts support quick setup before registration and stay private until saved and published", async () => setup(async client => {
  const owner = client(), visitor = client(), groupOwner = client();
  assert.equal((await groupOwner("/groups", "POST", { name: "Family plans", firstName: "Guest", lastName: "Example" })).status, 201);
  const draft = await owner("/auth/draft", "POST", { displayName: "Irene", theme: { ...defaultTheme, id: "bloom" } });
  assert.equal(draft.status, 201);
  assert.equal(draft.body.list.guest, true);
  assert.equal(draft.body.list.draft, true);
  assert.equal(draft.body.list.published, false);
  const oldSlug = draft.body.list.slug;
  assert.equal((await owner("/auth/draft", "POST", { displayName: "Different name" })).body.list.slug, oldSlug);
  assert.equal((await visitor("/lists/" + oldSlug)).status, 404);
  assert.equal((await owner("/me", "PATCH", { published: true })).status, 403);
  assert.equal((await owner("/groups/family-plans/join", "POST", { firstName: "Irene", lastName: "Example" })).status, 403);
  assert.equal((await owner("/groups", "POST", { name: "Another group", firstName: "Irene", lastName: "Example" })).status, 403);

  const profile = { ...defaultProfile, displayName: "Irene", hobbies: ["Music", "Reading"], drink: "Coffee" };
  const ideas = quickGiftSuggestions(profile).map(gift => gift.name);
  assert.ok(ideas.length >= 3);
  const invalid = await owner("/me/quick-setup", "POST", { profile, selectedGifts: ["Invalid suggestion"] });
  assert.equal(invalid.status, 400);
  assert.equal((await owner("/me")).body.list.items.length, 0);
  const quick = await owner("/me/quick-setup", "POST", { profile, selectedGifts: ideas });
  assert.equal(quick.status, 200);
  assert.equal(quick.body.added, ideas.length);
  assert.equal(quick.body.list.onboarded, true);
  assert.deepEqual(quick.body.list.profile.hobbies, ["Music", "Reading"]);
  assert.equal((await owner("/me/quick-setup", "POST", { profile, selectedGifts: ideas })).body.added, 0);
  assert.equal((await visitor("/lists/" + oldSlug)).status, 404);

  const saved = await owner("/auth/upgrade", "POST", { slug: "irene", password: "eight888" });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.list.draft, false);
  assert.equal(saved.body.list.guest, false);
  assert.equal(saved.body.list.items.length, ideas.length);
  assert.equal(saved.body.list.theme.id, "bloom");
  assert.equal((await visitor("/lists/irene")).status, 404);
  assert.equal((await owner("/me", "PATCH", { published: true })).status, 200);
  assert.equal((await visitor("/lists/irene")).body.list.items.length, ideas.length);
  assert.equal((await owner("/groups/family-plans/join", "POST", { firstName: "Irene", lastName: "Example" })).status, 200);
}));

test("expired temporary drafts lose editing access and are removed during cleanup", async () => setup(async (client, db) => {
  const owner = client();
  const draft = await owner("/auth/draft", "POST", { displayName: "Expiring draft" });
  assert.equal(draft.status, 201);
  db.prepare("UPDATE sessions SET expires = ?").run(Date.now() - 1);
  assert.equal((await owner("/me")).status, 401);
  const newDraft = await owner("/auth/draft", "POST", { displayName: "New draft" });
  assert.equal(newDraft.status, 201);
  assert.notEqual(newDraft.body.list.slug, draft.body.list.slug);
  createApp({ db, serveDist: false, limits: false });
  assert.equal(db.prepare("SELECT id FROM accounts WHERE slug = ?").get(draft.body.list.slug), undefined);
  assert.ok(db.prepare("SELECT id FROM accounts WHERE slug = ?").get(newDraft.body.list.slug));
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

test("Pinterest Trial previews colors from public Pin images and identifies specific gifts without saving imports", async () => {
  const thumbnail = await sharp({ create: { width: 20, height: 20, channels: 3, background: "#8f4c34" } }).png().toBuffer();
  const images = [];
  const mockImages = async url => {
    images.push(url);
    if (url.endsWith("/redirect.jpg")) return new Response(null, { status: 302, headers: { location: "https://i.pinimg.com/564x/sample.jpg" } });
    if (url.endsWith("/unsafe.jpg")) return new Response(null, { status: 302, headers: { location: "http://127.0.0.1/private" } });
    return new Response(thumbnail, { headers: { "Content-Type": "image/png" } });
  };
  const mocked = async (url, options) => {
    if (url.endsWith("/oauth/token")) return Response.json({ access_token: "test-token", expires_in: 3600 });
    if (url.includes("/boards?")) return Response.json({ items: [{ id: "10", name: "Style", privacy: "PUBLIC" }], bookmark: null });
    if (url.endsWith("/boards/10")) return Response.json({ id: "10", privacy: "PUBLIC" });
    if (url.includes("/boards/10/pins?")) return Response.json({ items: [
      { id: "1", title: "Gold rings", dominant_color: null, media: { images: { "1200x": { url: "https://i.pinimg.com/1200x/redirect.jpg" } } } },
      { id: "2", title: "Sunday outfit", alt_text: "Suede loafers", dominant_color: "#63623c" },
      { id: "3", title: "Ceramic trinkets", media: { images: { "600x": { url: "https://i.pinimg.com/600x/unsafe.jpg" } } } },
      { id: "4", title: "Spring meadow" },
    ] });
    throw new Error("Unexpected test request");
  };
  await setup(async client => {
    const owner = client(), outsider = client();
    await owner("/auth/draft", "POST", { displayName: "Irene" });
    let connect = await owner("/pinterest/connect", "POST");
    let url = new URL(connect.body.url);
    assert.equal(url.searchParams.get("scope"), "boards:read,pins:read");
    const cancelled = await owner("/pinterest/callback?error=access_denied&state=" + url.searchParams.get("state"), "GET", undefined, { redirect: "manual" });
    assert.equal(cancelled.headers.get("location"), "/studio?pinterest=cancelled");
    connect = await owner("/pinterest/connect", "POST");
    url = new URL(connect.body.url);
    await owner("/pinterest/callback?code=fake&state=" + url.searchParams.get("state"), "GET", undefined, { redirect: "manual" });
    assert.equal((await owner("/pinterest/status")).body.connected, true);
    assert.equal((await owner("/pinterest/status")).body.importEnabled, false);
    assert.equal((await owner("/pinterest/palette", "POST", { ids: ["1"] })).status, 400, "must browse the Pin before sampling");
    const pins = (await owner("/pinterest/boards/10/pins")).body.pins;
    assert.equal(pins[0].image, "https://i.pinimg.com/1200x/redirect.jpg");
    assert.equal(giftSuggestion(pins[0]).label, "Jewelry & accessories");
    assert.equal(giftSuggestion(pins[1]).label, "Shoes");
    assert.equal(giftSuggestion(pins[2]).label, "Trinkets & collectibles");
    assert.equal(giftSuggestion(pins[3]), null);
    assert.equal(giftSuggestion({ title: "Olive cotton tee" }).label, "Clothing & bags");
    assert.equal((await outsider("/pinterest/palette", "POST", { ids: ["1"] })).status, 401);
    assert.equal((await owner("/pinterest/palette", "POST", { ids: ["999"] })).status, 400);
    const palette = await owner("/pinterest/palette", "POST", { ids: ["1", "2", "3"] });
    assert.equal(palette.status, 200);
    assert.deepEqual(palette.body.colors, [{ id: "1", color: "#8f4c34" }, { id: "2", color: "#63623c" }, { id: "3", color: "" }]);
    assert.deepEqual(images.sort(), ["https://i.pinimg.com/1200x/redirect.jpg", "https://i.pinimg.com/564x/sample.jpg", "https://i.pinimg.com/600x/unsafe.jpg"].sort());
    assert.deepEqual(pinColors(palette.body.colors), ["#8f4c34", "#63623c"]);
    assert.equal(suggestPinTheme(palette.body.colors, defaultTheme).accent, "#8f4c34");
    assert.equal(suggestPinTheme([{ color: "#63623c" }, { color: "#d8c9a8" }, { color: "#73947d" }], defaultTheme).id, "linen");
    assert.equal((await owner("/pinterest/palette", "POST", { ids: ["1"] })).status, 200);
    assert.equal(images.length, 3, "sampled colors are reused within the browsing session");
    const list = (await owner("/me")).body.list;
    assert.equal(list.profile.mood.length, 0);
    assert.deepEqual(list.theme, defaultTheme);
    assert.equal((await owner("/me", "PATCH", { profile: { ...list.profile, mood: [{ pin: { id: "1", image: pins[0].image, color: palette.body.colors[0].color }, caption: "Gold rings" }] } })).status, 403);
    assert.equal((await owner("/pinterest/disconnect", "POST")).status, 200);
    assert.equal((await owner("/pinterest/palette", "POST", { ids: ["1"] })).status, 401);
  }, { pinterestConfig: { clientId: "test", clientSecret: "test", importApproved: false, imageFetcher: mockImages }, pinterestFetch: mocked });
});

test("Pinterest board loading retries transient failures and reports actionable provider errors", async () => {
  let mode = "transient";
  let requests = 0;
  const mocked = async url => {
    if (url.endsWith("/oauth/token")) {
      if (mode === "credentials") return Response.json({ error: "invalid_client" }, { status: 401 });
      if (mode === "scope") return Response.json({ access_token: "fake", scope: "boards:read" });
      return Response.json({ access_token: "fake", expires_in: 3600, scope: "boards:read pins:read" });
    }
    if (url.includes("/boards?")) {
      requests++;
      if (mode === "down" || (mode === "transient" && requests === 1)) throw new TypeError("fetch failed", { cause: { code: "ENOTFOUND" } });
      if (mode === "malformed") return new Response("<html>Gateway error</html>", { headers: { "content-type": "text/html" } });
      if (mode === "permissions") return Response.json({ code: 17 }, { status: 403 });
      if (mode === "expired") return Response.json({ code: 2 }, { status: 401 });
      return Response.json({ items: [{ id: "10", privacy: "PUBLIC", name: "Gift ideas" }] });
    }
    throw new Error("Unexpected mocked request");
  };
  await setup(async client => {
    const owner = client();
    await owner("/auth/draft", "POST", { displayName: "Board check" });
    async function authorize() {
      const connect = await owner("/pinterest/connect", "POST");
      const state = new URL(connect.body.url).searchParams.get("state");
      const callback = await owner("/pinterest/callback?code=fake&state=" + state, "GET", undefined, { redirect: "manual" });
      return callback.headers.get("location");
    }
    assert.equal(await authorize(), "/studio?pinterest=connected");
    const recovered = await owner("/pinterest/boards");
    assert.equal(recovered.status, 200);
    assert.equal(requests, 2);
    assert.equal(recovered.body.boards[0].name, "Gift ideas");
    mode = "down";
    const down = await owner("/pinterest/boards");
    assert.equal(down.status, 502);
    assert.match(down.body.error, /ENOTFOUND/);
    assert.equal((await owner("/pinterest/status")).body.connected, true);
    mode = "malformed";
    const malformed = await owner("/pinterest/boards");
    assert.equal(malformed.status, 502);
    assert.match(malformed.body.error, /unexpected response/);
    mode = "permissions";
    const forbidden = await owner("/pinterest/boards");
    assert.equal(forbidden.status, 403);
    assert.match(forbidden.body.error, /Pinterest code 17/);
    mode = "expired";
    assert.equal((await owner("/pinterest/boards")).status, 401);
    assert.equal((await owner("/pinterest/status")).body.connected, false);
    mode = "credentials";
    assert.equal(await authorize(), "/studio?pinterest=credentials-error");
    mode = "scope";
    assert.equal(await authorize(), "/studio?pinterest=scope-error");
    assert.equal((await owner("/pinterest/status")).body.connected, false);
  }, { pinterestConfig: { clientId: "test", clientSecret: "test" }, pinterestFetch: mocked });
});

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
