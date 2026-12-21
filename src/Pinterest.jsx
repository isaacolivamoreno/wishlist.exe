import React, { useEffect, useState } from "react";
import { ArrowUpRight, Check, Gift, ImagePlus, Link2, Palette, Pin, Plus, Sparkles } from "lucide-react";
import { api } from "./api.js";
import { defaultItem, themes } from "../shared/model.js";
import { giftCategory, parsePinLink, pinUrl, suggestPinTheme } from "../shared/pinterest.js";
import { Button, Field, Message } from "./ui.jsx";

export default function Pinterest({ list, update, setEditor }) {
  const [status, setStatus] = useState(null);
  const [boards, setBoards] = useState([]);
  const [boardBookmark, setBoardBookmark] = useState(null);
  const [board, setBoard] = useState("");
  const [pins, setPins] = useState([]);
  const [bookmark, setBookmark] = useState(null);
  const [selected, setSelected] = useState([]);
  const [filter, setFilter] = useState(false);
  const [manual, setManual] = useState("");
  const [manualTitle, setManualTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    api("/pinterest/status").then(result => { setStatus(result); if (result.connected) loadBoards(); }).catch(err => setError(err.message));
  }, []);
  async function loadBoards(next = "") {
    setBusy(true);setError("");
    try { const result = await api("/pinterest/boards" + (next ? "?bookmark=" + encodeURIComponent(next) : ""));setBoards(old => next ? [...old,...result.boards] : result.boards);setBoardBookmark(result.bookmark); }
    catch(err){setError(err.message);}
    finally{setBusy(false);}
  }
  async function loadPins(id, next = "") {
    setBoard(id);setBusy(true);setError("");
    if (!next) setPins([]);
    try { const result = await api("/pinterest/boards/" + id + "/pins" + (next ? "?bookmark=" + encodeURIComponent(next) : ""));setPins(old => next ? [...old,...result.pins] : result.pins);setBookmark(result.bookmark); }
    catch(err){setError(err.message);}
    finally{setBusy(false);}
  }
  async function connect() {
    setBusy(true);setError("");
    try { const {url} = await api("/pinterest/connect",{method:"POST"});location.assign(url); }
    catch(err){setError(err.message);setBusy(false);}
  }
  async function disconnect() {
    try { await api("/pinterest/disconnect",{method:"POST"});setStatus(old=>({...old,connected:false}));setBoards([]);setPins([]);setSelected([]); }
    catch(err){setError(err.message);}
  }
  const pinData = pin => ({id:pin.id,image:pin.image || "",color:pin.color || ""});
  const remaining = 6 - list.profile.mood.length;
  const chosenTheme = suggestPinTheme(selected,list.theme);
  function toggle(pin) {
    if (selected.some(value => value.id === pin.id)) setSelected(old=>old.filter(value=>value.id!==pin.id));
    else if (selected.length < 6) setSelected(old=>[...old,pin]);
  }
  async function addMood(selection, withTheme) {
    const fresh = selection.filter(pin=>!list.profile.mood.some(photo=>photo.pin?.id===pin.id));
    if (!fresh.length) {setMessage("Those pins are already on your moodboard.");return;}
    if (fresh.length > remaining) {setError("Your moodboard holds six photos. Remove an existing photo in Page details first.");return;}
    setBusy(true);setError("");setMessage("");
    try {
      const mood = [...list.profile.mood,...fresh.map(pin=>({image:"",pin:pinData(pin),caption:(pin.title || "").slice(0,80)}))];
      const body = {profile:{...list.profile,mood}};
      if(withTheme && chosenTheme) body.theme=chosenTheme;
      await update(body);setSelected([]);setMessage(withTheme && chosenTheme ? "Moodboard and suggested style applied." : "Pins added to your moodboard.");
    } catch(err){setError(err.message);}
    finally{setBusy(false);}
  }
  function addGift(pin) {
    setEditor({...defaultItem,name:pin.title || "Pinterest-inspired gift",category:giftCategory(pin)||"Other",pin:pinData(pin)});
  }
  function manualPin(asGift) {
    const pin=parsePinLink(manual);
    if(!pin){setError("Paste a full Pinterest pin link, such as https://www.pinterest.com/pin/123456/.");return;}
    const value={...pin,title:manualTitle.trim()||"Pinterest inspiration",description:""};
    if(asGift)addGift(value); else addMood([value],false);
  }
  return <section className="pinterest-panel">
    <div className="panel-heading"><div><h1>Pinterest inspiration <span className="beta-label">Beta</span></h1><p>Collect pins, find gifts in your boards, and turn your saved style into a wishlist.</p></div></div>
    <div className="settings-card pinterest-connect"><span className="pinterest-mark"><Pin size={26}/></span><div><h3>{status?.connected?"Pinterest connected":"Connect Pinterest"}</h3><p>Browse your public boards and discover gift and style ideas. {status?.importEnabled ? "Selected pins can appear on your shared wishlist with links back to Pinterest." : "The connected picker is read-only while Pin imports await approval."}</p>{status && !status.enabled && <p className="field-hint">Account connection will open when the beta has Pinterest developer approval. You can add pin links manually today.</p>}</div>{status?.connected ? <Button variant="secondary" onClick={disconnect}>Disconnect</Button> : <Button disabled={!status?.enabled || busy} onClick={connect}><Link2 size={17}/> Connect</Button>}</div>
    <p className="field-hint">Learn how your connection and Pin data are handled in the <a className="subtle-link" href="/privacy" target="_blank" rel="noopener noreferrer">privacy policy</a>.</p>
    <Message error>{error}</Message><Message>{message}</Message>
    {status?.connected && <div className="pin-library"><div className="board-list"><h3>Public boards</h3>{boards.map(value=><button type="button" key={value.id} className={board===value.id?"active":""} onClick={()=>loadPins(value.id)}>{value.image?<img src={value.image} alt=""/>:<Pin size={17}/>}<span>{value.name}</span></button>)}{boardBookmark&&<Button variant="secondary" disabled={busy} onClick={()=>loadBoards(boardBookmark)}>More boards</Button>}</div><div className="pin-results">
      <div className="pin-toolbar"><h3>{board?"Saved pins":"Choose a board"}</h3><label className="toggle-check"><input type="checkbox" checked={filter} onChange={event=>setFilter(event.target.checked)}/> Gift suggestions only</label></div>
      {board && <p className="field-hint">{status.importEnabled ? "Select up to six pins for your moodboard, or turn an individual find into a gift idea." : "Select up to six Pins to preview a color palette, or open an individual Pin on Pinterest."}</p>}
      <div className="pin-grid">{pins.filter(pin=>!filter||giftCategory(pin)).map(pin=><article className={"pin-card "+(selected.some(value=>value.id===pin.id)?"selected":"")} key={pin.id}><button type="button" aria-label={"Select "+pin.title} aria-pressed={selected.some(value=>value.id===pin.id)} className="pin-select" onClick={()=>toggle(pin)}>{pin.image?<img src={pin.image} alt={pin.title}/>:<Pin size={31}/>}<span className="pin-select-mark">{selected.some(value=>value.id===pin.id)?<Check size={17}/>:<Plus size={17}/>}</span></button><div className="pin-card-body"><a href={pinUrl(pin.id)} target="_blank" rel="noopener noreferrer">{pin.title} <ArrowUpRight size={13}/></a><span className="field-hint">{giftCategory(pin)||"Inspiration"}</span>{status.importEnabled && <Button variant="secondary" onClick={()=>addGift(pin)}><Gift size={15}/> Gift idea</Button>}</div></article>)}</div>
      {busy&&<p className="field-hint">Loading…</p>}{bookmark&&<Button variant="secondary" disabled={busy} onClick={()=>loadPins(board,bookmark)}>More pins</Button>}
      {selected.length>0&&<div className="pin-import"><h3>{selected.length} selected{status.importEnabled && " · " + remaining + " moodboard spaces"}</h3>{chosenTheme&&<div className="pin-color-preview"><span style={{background:chosenTheme.accent}}/><span style={{background:chosenTheme.secondary}}/><strong>{themes.find(value=>value.id===chosenTheme.id)?.name} theme</strong></div>}{status.importEnabled ? <div className="form-actions"><Button variant="secondary" disabled={busy} onClick={()=>addMood(selected,false)}><ImagePlus size={17}/> Add pins</Button>{chosenTheme&&<Button disabled={busy} onClick={()=>addMood(selected,true)}><Palette size={17}/> Import mood & colors</Button>}</div> : <p className="field-hint">Pin imports will be available after Pinterest approves this use. You can add a public Pin link below.</p>}</div>}
    </div></div>}
    <div className="settings-card"><h3>Add a public pin link</h3><p>Paste a pin link to use as an inspiration reference or gift idea.</p><div className="form-stack"><Field label="Pinterest pin URL"><input type="url" value={manual} onChange={event=>setManual(event.target.value)} placeholder="https://www.pinterest.com/pin/…/"/></Field><Field label="Title (optional)"><input value={manualTitle} maxLength={120} onChange={event=>setManualTitle(event.target.value)} placeholder="A piece of jewelry, my favorite style..."/></Field><div className="form-actions"><Button variant="secondary" onClick={()=>manualPin(false)} disabled={busy||!manual}><ImagePlus size={17}/> Add to moodboard</Button><Button onClick={()=>manualPin(true)} disabled={!manual}><Gift size={17}/> Add as gift idea</Button></div></div></div>
  </section>;
}
