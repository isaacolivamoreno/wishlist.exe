import React, { useEffect, useState } from "react";
import { ArrowUpRight, Check, Gift, ImagePlus, Link2, Palette, Pin, Plus, X } from "lucide-react";
import { api } from "./api.js";
import { defaultItem, themes, themeStyles } from "../shared/model.js";
import { giftCategory, giftSuggestion, parsePinLink, pinColors, pinUrl, suggestPinTheme } from "../shared/pinterest.js";
import { Button, Field, Message, SwatchStrip, WindowBar } from "./ui.jsx";

function pinData(pin) {
  return { id: pin.id, image: pin.image || "", color: pin.color || "" };
}

function PinPreview({ pins, theme, profile }) {
  return <div className={"style-preview theme-frame theme-" + theme.id} style={themeStyles(theme)}>
    <div className="style-preview-top"><h2>{profile.title || profile.displayName + "'s wishlist"}</h2><p>{themes.find(value => value.id === theme.id)?.name} theme</p></div>
    <SwatchStrip theme={theme} colors={pinColors(pins)}/>
    <div className="style-preview-body">
      <WindowBar title="Mood board" as="h3"/>
      <div className="pin-preview-mood">
        {pins.map(pin => <figure key={pin.id}><a href={pinUrl(pin.id)} target="_blank" rel="noopener noreferrer">{pin.image ? <img src={pin.image} alt={pin.title} loading="lazy"/> : <Pin size={24}/>}<span>{pin.title} <ArrowUpRight size={12}/></span></a></figure>)}
      </div>
    </div>
  </div>;
}

export default function Pinterest({ list, update, setEditor }) {
  const [status, setStatus] = useState(null);
  const [boards, setBoards] = useState([]);
  const [boardBookmark, setBoardBookmark] = useState(null);
  const [board, setBoard] = useState("");
  const [pins, setPins] = useState([]);
  const [bookmark, setBookmark] = useState(null);
  const [selected, setSelected] = useState([]);
  const [filter, setFilter] = useState("all");
  const [preview, setPreview] = useState(false);
  const [colorPending, setColorPending] = useState([]);
  const [manual, setManual] = useState("");
  const [manualTitle, setManualTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  function clearConnection() {
    setStatus(old => old ? { ...old, connected: false } : old);
    setBoards([]); setBoardBookmark(null); setBoard(""); setPins([]); setBookmark(null);
    setSelected([]); setPreview(false); setColorPending([]); setFilter("all");
  }

  function handleError(err) {
    if (err.status === 401) clearConnection();
    setError(err.message);
  }

  useEffect(() => {
    const url = new URL(location.href);
    const outcome = url.searchParams.get("pinterest");
    const connectionErrors = {
      error: "Pinterest could not complete the connection. Check the app credentials and redirect URI, then try again.",
      "session-expired": "The Pinterest sign-in session expired. Return to wishlist.exe and click Connect again.",
      "authorization-error": "Pinterest did not complete authorization. Try connecting again and approve the requested permissions.",
      "credentials-error": "Pinterest rejected the configured app credentials. Check the App ID and App secret in the NAS configuration.",
      "token-error": "Pinterest could not exchange the authorization code. Verify the redirect URI and try connecting again.",
      "scope-error": "Pinterest did not grant both board and Pin permissions. Check the app's approved access and reconnect.",
      "network-error": "Wishlist.exe could not reach Pinterest during sign-in. Try connecting again.",
    };
    if (connectionErrors[outcome]) setError(connectionErrors[outcome]);
    if (outcome === "cancelled") setMessage("Pinterest connection cancelled. You can connect whenever you're ready.");
    if (outcome) {
      url.searchParams.delete("pinterest");
      history.replaceState(history.state, "", url);
    }
    api("/pinterest/status").then(result => {
      setStatus(result);
      if (result.connected) loadBoards();
      else if (outcome === "connected") setError("The Pinterest session expired. Connect again to browse your boards.");
    }).catch(handleError);
  }, []);

  async function loadBoards(next = "") {
    setBusy(true); setError("");
    try {
      const path = "/pinterest/boards" + (next ? "?bookmark=" + encodeURIComponent(next) : "");
      let result;
      try { result = await api(path); }
      catch (err) {
        // A transient gateway error can occur immediately after the OAuth redirect.
        if (![502, 503, 504].includes(err.status) || err.body?.error) throw err;
        result = await api(path);
      }
      setBoards(old => next ? [...old, ...result.boards.filter(value => !old.some(item => item.id === value.id))] : result.boards);
      setBoardBookmark(result.bookmark);
    } catch (err) { handleError(err); }
    finally { setBusy(false); }
  }

  async function loadPins(id, next = "") {
    setBoard(id); setBusy(true); setError("");
    if (!next) { setPins([]); setBookmark(null); setFilter("all"); }
    try {
      const result = await api("/pinterest/boards/" + id + "/pins" + (next ? "?bookmark=" + encodeURIComponent(next) : ""));
      setPins(old => next ? [...old, ...result.pins.filter(pin => !old.some(value => value.id === pin.id))] : result.pins);
      setBookmark(result.bookmark);
    } catch (err) { handleError(err); }
    finally { setBusy(false); }
  }

  async function connect() {
    setBusy(true); setError(""); setMessage("");
    try { const { url } = await api("/pinterest/connect", { method: "POST" }); location.assign(url); }
    catch (err) { handleError(err); setBusy(false); }
  }

  async function disconnect() {
    setBusy(true); setError(""); setMessage("");
    try { await api("/pinterest/disconnect", { method: "POST" }); clearConnection(); }
    catch (err) { handleError(err); }
    finally { setBusy(false); }
  }

  async function sampleColor(pin) {
    setColorPending(old => [...old, pin.id]);
    try {
      const result = await api("/pinterest/palette", { method: "POST", body: { ids: [pin.id] } });
      const color = result.colors.find(value => value.id === pin.id)?.color;
      if (color) {
        const withColor = old => old.map(value => value.id === pin.id ? { ...value, color } : value);
        setPins(withColor); setSelected(withColor);
      }
    } catch (err) {
      if (err.status === 401) handleError(err);
    } finally { setColorPending(old => old.filter(id => id !== pin.id)); }
  }

  function toggle(pin) {
    if (selected.some(value => value.id === pin.id)) {
      setSelected(old => old.filter(value => value.id !== pin.id));
    } else if (selected.length < 6) {
      setSelected(old => [...old, pin]);
      if (!pin.color && pin.image && !colorPending.includes(pin.id)) sampleColor(pin);
    }
  }

  const remaining = 6 - list.profile.mood.length;
  const chosenTheme = suggestPinTheme(selected, list.theme);
  const selectedColors = pinColors(selected);
  const sampling = selected.some(pin => colorPending.includes(pin.id));
  const giftTypes = [...new Set(pins.map(pin => giftSuggestion(pin)?.label).filter(Boolean))];
  const visiblePins = pins.filter(pin => filter === "all" || (filter === "gifts" ? giftSuggestion(pin) : giftSuggestion(pin)?.label === filter));

  function colorProfile() {
    return { ...list.profile, favoriteColors: [...new Set([...(list.profile.favoriteColors || []), ...selectedColors])].slice(0, 6) };
  }

  async function addMood(selection, withTheme) {
    const fresh = selection.filter(pin => !list.profile.mood.some(photo => photo.pin?.id === pin.id));
    if (fresh.length > remaining) { setError("Your moodboard holds six photos. Remove an existing photo in Page details first, or apply only the colors."); return; }
    if (!fresh.length && !withTheme) { setMessage("Those Pins are already on your moodboard."); return; }
    setBusy(true); setError(""); setMessage("");
    try {
      const mood = [...list.profile.mood, ...fresh.map(pin => ({ image: "", pin: pinData(pin), caption: (pin.title || "").slice(0, 80) }))];
      const body = { profile: { ...(withTheme ? colorProfile() : list.profile), mood } };
      if (withTheme && chosenTheme) body.theme = chosenTheme;
      await update(body);
      setSelected([]); setPreview(false);
      setMessage(withTheme && chosenTheme ? "Moodboard and suggested style applied." : "Pins added to your moodboard.");
    } catch (err) { handleError(err); }
    finally { setBusy(false); }
  }

  async function applyColors() {
    if (!chosenTheme) return;
    setBusy(true); setError(""); setMessage("");
    try { await update({ theme: chosenTheme, profile: colorProfile() }); setMessage("Suggested theme and colors applied."); }
    catch (err) { handleError(err); }
    finally { setBusy(false); }
  }

  function addGift(pin) {
    setEditor({ ...defaultItem, name: pin.title || "Pinterest-inspired gift", category: giftCategory(pin) || "Other", pin: pinData(pin) });
  }

  function manualPin(asGift) {
    const pin = parsePinLink(manual);
    if (!pin) { setError("Paste a full Pinterest Pin link, such as https://www.pinterest.com/pin/123456/."); return; }
    const value = { ...pin, title: manualTitle.trim() || "Pinterest inspiration", description: "" };
    if (asGift) addGift(value); else addMood([value], false);
  }

  return <section className="pinterest-panel">
    <div className="panel-heading"><div><h1>Pinterest inspiration <span className="beta-label">Beta</span></h1><p>Find gifts and turn your saved inspiration into a personal style.</p></div></div>
    <div className="settings-card pinterest-connect">
      <span className="pinterest-mark"><Pin size={26}/></span>
      <div><h3>{status?.connected ? "Pinterest connected" : "Connect Pinterest"}</h3><p>{status?.importEnabled ? "Choose public Pins to style your wishlist and add gift ideas." : "Browse your public boards, preview a moodboard and find gift suggestions. Saving connected Pin imports requires approval."}</p>{status && !status.enabled && <p className="field-hint">The account connection is not configured yet. Public Pin links can still be added manually.</p>}</div>
      {status?.connected ? <Button variant="secondary" disabled={busy} onClick={disconnect}>Disconnect</Button> : <Button disabled={!status?.enabled || busy} onClick={connect}><Link2 size={17}/> {busy ? "Connecting…" : "Connect"}</Button>}
    </div>
    <p className="field-hint">Learn how your connection and Pin data are handled in the <a className="subtle-link" href="/privacy" target="_blank" rel="noopener noreferrer">privacy policy</a>.</p>
    <Message error>{error}</Message><Message>{message}</Message>
    {status?.connected && <div className="pin-library">
      <div className="board-list"><div className="pin-board-heading"><h3>Public boards</h3><button className="subtle-link" type="button" disabled={busy} onClick={() => loadBoards()}>Reload</button></div>{boards.map(value => <button type="button" key={value.id} className={board === value.id ? "active" : ""} disabled={busy} onClick={() => loadPins(value.id)}>{value.image ? <img src={value.image} alt=""/> : <Pin size={17}/>}<span>{value.name}</span></button>)}{!boards.length && !busy && <p className="field-hint">{error ? "Retry loading boards above." : "No public boards found. Check that your inspiration board is public on Pinterest."}</p>}{boardBookmark && <Button variant="secondary" disabled={busy} onClick={() => loadBoards(boardBookmark)}>More boards</Button>}</div>
      <div className="pin-results">
        <div className="pin-toolbar"><h3>{boards.find(value => value.id === board)?.name || "Choose a board"}</h3>{board && <select aria-label="Filter gift suggestions" value={filter} onChange={event => setFilter(event.target.value)}><option value="all">All Pins</option><option value="gifts">Gift suggestions only</option>{giftTypes.map(type => <option key={type}>{type}</option>)}</select>}</div>
        {selected.length > 0 && <div className="pin-import">
          <div className="pin-selection-heading"><h3>{selected.length} of 6 selected</h3><button type="button" className="subtle-link" onClick={() => { setSelected([]); setPreview(false); }}>Clear selection</button></div>
          <div className="pin-selection-list">{selected.map(pin => <button key={pin.id} type="button" onClick={() => toggle(pin)} aria-label={`Remove ${pin.title}`} title={pin.title}>{pin.title} <X size={13}/></button>)}</div>
          {chosenTheme ? <div className="pin-color-preview">{selectedColors.map(color => <span key={color} title={color} style={{ background: color }}/>)}<strong>{themes.find(value => value.id === chosenTheme.id)?.name} theme</strong></div> : <p className="field-hint">{sampling ? "Finding colors in your selected Pins…" : "Select a Pin with color information to suggest a theme."}</p>}
          <Button variant="secondary" onClick={() => setPreview(value => !value)}><Palette size={17}/> {preview ? "Hide moodboard preview" : "Preview mood & colors"}</Button>
          {preview && <PinPreview pins={selected} theme={chosenTheme || list.theme} profile={list.profile}/>}
          {status.importEnabled ? <><p className="field-hint">{remaining} moodboard spaces available. Importing colors also adds selected colors to your favorite swatches where there's room.</p><div className="form-actions"><Button variant="secondary" disabled={busy || sampling} onClick={() => addMood(selected, false)}><ImagePlus size={17}/> Add Pins</Button>{chosenTheme && <><Button variant="secondary" disabled={busy || sampling} onClick={applyColors}>Apply colors only</Button><Button disabled={busy || sampling} onClick={() => addMood(selected, true)}><Palette size={17}/> Import mood & colors</Button></>}</div></> : <p className="field-hint">This preview is private and temporary. Saving connected Pins or applying the suggested style will open after Pinterest approves that use.</p>}
        </div>}
        {board && <p className="field-hint">Select Pins to build a moodboard and preview its colors. Choose a gift filter to find potential gifts.</p>}
        <div className="pin-grid">{visiblePins.map(pin => {
          const isSelected = selected.some(value => value.id === pin.id);
          return <article className={"pin-card " + (isSelected ? "selected" : "")} key={pin.id}>
            <button type="button" aria-label={"Select " + pin.title} aria-pressed={isSelected} disabled={!isSelected && selected.length >= 6} className="pin-select" onClick={() => toggle(pin)}>{pin.image ? <img src={pin.image} alt={pin.title} loading="lazy"/> : <Pin size={31}/>}<span className="pin-select-mark">{isSelected ? <Check size={17}/> : <Plus size={17}/>}</span></button>
            <div className="pin-card-body"><a href={pinUrl(pin.id)} target="_blank" rel="noopener noreferrer">{pin.title} <ArrowUpRight size={13}/></a><span className="field-hint">{giftSuggestion(pin)?.label || "Inspiration"}</span>{status.importEnabled && <Button variant="secondary" disabled={busy} onClick={() => addGift(pin)}><Gift size={15}/> Gift idea</Button>}</div>
          </article>;
        })}</div>
        {busy && <p className="field-hint">Loading…</p>}
        {board && !busy && !visiblePins.length && <p className="field-hint">{pins.length ? "No Pins match this gift type. Try All Pins or load more." : "This board has no available Pins yet."}</p>}
        {bookmark && <Button variant="secondary" disabled={busy} onClick={() => loadPins(board, bookmark)}>More Pins</Button>}
      </div>
    </div>}
    <div className="settings-card pin-manual"><h3>Add a public Pin link</h3><p>Paste a public Pin link to use as an inspiration reference or gift idea.</p><div className="form-stack"><Field label="Pinterest Pin URL"><input type="url" value={manual} onChange={event => setManual(event.target.value)} placeholder="https://www.pinterest.com/pin/…/"/></Field><Field label="Title (optional)"><input value={manualTitle} onChange={event => setManualTitle(event.target.value)} maxLength={120} placeholder="A piece of jewelry, my favorite style…"/></Field><div className="form-actions"><Button variant="secondary" onClick={() => manualPin(false)} disabled={busy || !manual}><ImagePlus size={17}/> Add to moodboard</Button><Button onClick={() => manualPin(true)} disabled={busy || !manual}><Gift size={17}/> Add as gift idea</Button></div></div></div>
  </section>;
}
