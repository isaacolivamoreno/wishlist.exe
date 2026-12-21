import React, { useEffect, useMemo, useState } from "react";
import { ArrowLeft, ArrowUpRight, CheckCircle2, EyeOff, Gift, Heart, Link2, Lock, Search, Sparkles } from "lucide-react";
import { budgetLabel, budgets, categories, priceLabel, themeStyles } from "../shared/model.js";
import { api, copyText, photoUrl, shareUrl } from "./api.js";
import { pinUrl } from "../shared/pinterest.js";
import { Brand, Button, ChipGroup, Empty, GiftIcon, Initials, Message, WindowBar, SwatchStrip } from "./ui.jsx";
import { demoList } from "./demo.js";

export function Preferences({ profile, compact = false }) {
  const details = [
    ["Favorite drink", profile.drink], ["Food & little treats", profile.food],
    ["Interests", profile.hobbies?.join(" · ")], ["Gift preferences", profile.giftTypes?.join(" · ")],
    ["Favorite places & brands", profile.favorites], ["Style & colors", profile.styleNotes],
    ["Things I would use", profile.wants], ["Things to skip", profile.avoid], ["Sizes & fit", profile.sizes],
  ].filter(([, value]) => value);
  if (!details.length && !profile.favoriteColors?.length && !profile.discogs) return null;
  return <section className={"preferences window-panel " + (compact ? "compact" : "")}><WindowBar title="A little about me"/><div className="preference-grid">{profile.discogs && <div className="preference"><span>Music collection</span><a className="discogs-link" href={profile.discogs} target="_blank" rel="noopener noreferrer">Browse my Discogs collection & wantlist <ArrowUpRight size={14}/></a></div>}{profile.favoriteColors?.length>0&&<div className="preference"><span>Favorite colors</span><div className="public-color-swatches">{profile.favoriteColors.map(hex=><i key={hex} title={hex} style={{background:hex}}/>)}</div></div>}{details.map(([title, value]) => <div className="preference" key={title}><span>{title}</span><p>{value}</p></div>)}</div></section>;
}

export function GiftCard({ gift, currency, owner, onClaim, busy }) {
  let host = "";
  try { host = new URL(gift.url).hostname.replace(/^www\./, ""); } catch {}
  const claimed = !owner && Boolean(gift.claimed);
  return <article className={"gift-card " + (gift.kind !== "Specific item" ? "idea-card " : "") + (claimed ? "claimed" : "")}>
    <div className="gift-image">
      {gift.pin?.image && !gift.image ? <a className="pin-image-link" href={pinUrl(gift.pin.id)} target="_blank" rel="noopener noreferrer"><img src={gift.pin.image} alt={gift.name} loading="lazy"/></a> : gift.image ? <img src={photoUrl(gift.image)} alt={gift.name} loading="lazy" /> : <span><GiftIcon category={gift.category} size={50} /></span>}
      {gift.priority && !gift.pin && <span className="priority"><Heart size={13} fill="currentColor" /> Most wanted</span>}
      {claimed && !gift.pin && <span className="claimed-overlay"><CheckCircle2 size={15} /> {gift.claimedByYou ? "Claimed by you" : "Already claimed"}</span>}
    </div>
    <div className="gift-info">
      <div className="gift-meta"><span className="category-tag">{gift.category}</span><span className="type-tag">{gift.kind}</span>{gift.store&&<span className="store-tag">{gift.store}</span>}</div>
      <h3>{gift.name}</h3>{gift.pin && <a href={pinUrl(gift.pin.id)} target="_blank" rel="noopener noreferrer" className="pin-credit">From Pinterest <ArrowUpRight size={13}/></a>}
      {gift.description && <p>{gift.description}</p>}{gift.note&&<p className="gift-note">{gift.note}</p>}
      <div className="gift-bottom">
        <strong>{gift.price == null || gift.price === "" ? budgetLabel(gift.budget, currency) : priceLabel(gift.price, currency)}</strong>
        {gift.url && <a href={gift.url} target="_blank" rel="noopener noreferrer" className="product-link" title={host}>View <ArrowUpRight size={14} /></a>}
      </div>
      {!owner && <button className={"claim-button " + (claimed ? "is-claimed" : "")} type="button" disabled={busy || (claimed && !gift.claimedByYou)} onClick={() => onClaim(gift)}>{busy ? "Saving…" : gift.claimedByYou ? "Undo my claim" : claimed ? "Already claimed" : <><Gift size={17} /> Claim this gift</>}</button>}
    </div>
  </article>;
}

export function Wishlist({ list, owner = false, preview = false, onClaim, busyId, message, onShare }) {
  const { profile, theme, items } = list;
  const [category, setCategory] = useState("All");
  const [query, setQuery] = useState("");
  const [availableOnly, setAvailableOnly] = useState(false);
  const filters = ["All", ...categories.filter(cat => items.some(gift => gift.category === cat))];
  const visible = items.filter(gift => (category === "All" || gift.category === category) &&
    (!availableOnly || owner || !gift.claimed) && (!query || [gift.name, gift.description, gift.category].join(" ").toLowerCase().includes(query.toLowerCase())));
  const title = profile.title || (profile.displayName + "'s wishlist");

  return <div className={"personal-page theme-frame theme-" + theme.id + " layout-" + theme.layout + (preview ? " preview-page" : "")} style={themeStyles(theme)}>
    <div className="personal-top"><div className="personal-header">
      <div className="personal-heading">
        <div><p className="personal-eyebrow">wishlist.exe {profile.occasion !== "Everyday wishlist" && " / " + profile.occasion}</p><h1>{title}</h1>{profile.bio && <p className="personal-bio">{profile.bio}</p>}</div>
      </div>
      {!preview && onShare && <button className="share-outline" type="button" onClick={onShare}><Link2 size={17} /> Share list</button>}
    </div><SwatchStrip theme={theme} colors={profile.favoriteColors}/></div>
    <div className="personal-content">
      {profile.mood?.length > 0 && <section className="mood-section window-panel"><WindowBar title="Mood board" meta="inspiration"/><div className="mood-grid">{profile.mood.map((photo, index) => <figure key={(photo.image || photo.pin?.id) + index}>{photo.pin ? <a href={pinUrl(photo.pin.id)} target="_blank" rel="noopener noreferrer" className="mood-pin">{(photo.pin.image||photo.image) && <img src={photo.pin.image||photoUrl(photo.image)} alt={photo.caption || "Pinterest inspiration"} loading="lazy"/>}<span>View on Pinterest <ArrowUpRight size={13}/></span></a> : <img src={photoUrl(photo.image)} alt={photo.caption || "Inspiration photo"} loading="lazy" />}{photo.caption && <figcaption>{photo.caption}</figcaption>}</figure>)}</div></section>}
      <Preferences profile={profile} />
      {owner ? <p className="surprise-note"><EyeOff size={18}/> Surprise Mode is on. Gift claims are hidden from you.</p> : <p className="surprise-note"><Lock size={17}/> Claim a gift anonymously to reserve it. {profile.displayName} won't see your choice.</p>}
      <section className="gift-section">
        <div className="gift-section-heading"><h2>Gift ideas</h2><span>{items.length} {items.length === 1 ? "idea" : "ideas"}</span></div>
        {items.length > 0 && <div className="gift-filters"><div className="theme-filters">{filters.map(cat => <button type="button" key={cat} className={category === cat ? "active" : ""} onClick={() => setCategory(cat)}>{cat}</button>)}</div><div className="gift-filter-tools"><label className="gift-search"><Search size={17} /><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Find a gift" aria-label="Find a gift" /></label>{!owner && <label className="toggle-check"><input type="checkbox" checked={availableOnly} onChange={event => setAvailableOnly(event.target.checked)} /> Available only</label>}</div></div>}
        <Message>{message}</Message>
        {visible.length === 0 ? <Empty title={items.length ? "No matching gifts" : "Little things to come"} description={items.length ? "Try another category or search." : "More gift ideas will appear here soon."} /> : budgets.map(budget => {
          const gifts = visible.filter(gift => gift.budget === budget.id);
          return gifts.length > 0 && <div className="budget-group window-panel" data-budget={budget.id} key={budget.id}><WindowBar title={budgetLabel(budget.id, profile.currency)} meta={gifts.length + " items"} as="h3"/><div className="personal-gifts">{gifts.map(gift => <GiftCard key={gift.id} gift={gift} currency={profile.currency} owner={owner} onClaim={onClaim} busy={busyId === gift.id} />)}</div></div>;
        })}
      </section>
    </div>
    <div className="personal-footer"><Gift size={16} /> Made with wishlist. <a href="/">Make your own</a><a href="/privacy" target="_blank" rel="noopener noreferrer">Privacy policy</a></div>
  </div>;
}

export function PublicPage({ handle, example, exampleTheme, navigate }) {
  const [list, setList] = useState(example ? demoList : null);
  const [owner, setOwner] = useState(false);
  const [authenticatedOwner,setAuthenticatedOwner]=useState(false);
  const [safeMode,setSafeMode]=useState(()=>{try{return new URLSearchParams(location.search).get("surprise")==="1"||localStorage.getItem("wishlist-surprise-"+handle)==="1";}catch{return false;}});
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState("");
  async function load(signal) {
    try {
      const result = await api("/lists/" + encodeURIComponent(handle) + (safeMode?"?surprise=1":""), { signal });
      setList(result.list);
      setOwner(result.viewerIsOwner||result.surprise===true);
      setAuthenticatedOwner(result.viewerIsOwner);
      setError("");
    } catch (err) {
      if (err.name !== "AbortError") { setError(err.message); if (err.status === 404) setList(null); }
    }
  }
  useEffect(() => {
    if (example) return;
    const controller = new AbortController();
    load(controller.signal);
    const refresh = () => { if (!document.hidden) load(controller.signal); };
    const timer = setInterval(refresh, 20000);
    window.addEventListener("focus", refresh);
    return () => { controller.abort(); clearInterval(timer); window.removeEventListener("focus", refresh); };
  }, [handle, example, safeMode]);
  useEffect(() => {
    if (!list) return;
    document.title = (list.profile.title || list.profile.displayName + "'s wishlist") + " | wishlist.exe";
    const meta = document.createElement("meta");
    meta.name = "robots";
    meta.content = "noindex";
    document.head.appendChild(meta);
    return () => { meta.remove(); document.title = "wishlist.exe | Personal wishlists"; };
  }, [list?.profile.title, list?.profile.displayName]);

  async function claim(gift) {
    if (busy) return;
    setBusy(gift.id);
    setMessage("");
    if (example) {
      setList(old => ({ ...old, items: old.items.map(entry => entry.id === gift.id ? { ...entry, claimed: !entry.claimedByYou, claimedByYou: !entry.claimedByYou } : entry) }));
      setMessage(gift.claimedByYou ? "Example claim released." : "Example gift reserved. This is a demo list.");
      setBusy("");
      return;
    }
    try {
      const state = await api("/lists/" + encodeURIComponent(handle) + "/claims/" + gift.id, { method: gift.claimedByYou ? "DELETE" : "POST" });
      setList(old => ({ ...old, items: old.items.map(entry => entry.id === gift.id ? { ...entry, ...state } : entry) }));
      setMessage(gift.claimedByYou ? "Your claim was released." : "Reserved! Your gift stays a surprise.");
    } catch (err) {
      setMessage(err.message);
      if (err.status === 409) setList(old => ({ ...old, items: old.items.map(entry => entry.id === gift.id ? { ...entry, claimed: true, claimedByYou: false } : entry) }));
    } finally { setBusy(""); }
  }

  async function share() {
    const url = example ? location.href : shareUrl(handle);
    setMessage(await copyText(url) ? "Link copied." : url);
  }

  const visibleList = example && exampleTheme ? { ...list, theme: exampleTheme } : list;
  const activeTheme = visibleList?.theme;
  return <div className={activeTheme ? "public-shell theme-frame theme-" + activeTheme.id : "public-shell"} style={activeTheme ? themeStyles(activeTheme) : undefined}><div className="public-top"><Brand navigate={navigate} />{owner ? <div className="public-controls">{!authenticatedOwner&&list?.guest ? <span className="field-hint">Edit on the device you joined from.</span> : <Button variant="quiet" onClick={() => navigate(authenticatedOwner?"/studio":"/login?who="+encodeURIComponent(handle))}><EyeOff size={16} /> {authenticatedOwner?"My dashboard":"Edit my wishlist"}</Button>}{!authenticatedOwner&&<button className="subtle-link" onClick={()=>{try{localStorage.removeItem("wishlist-surprise-"+handle);}catch{} setSafeMode(false);}}>Show gift claims</button>}</div> : <Button variant="quiet" onClick={() => navigate("/create")}>Make your own <ArrowUpRight size={16} /></Button>}</div>
    {example && <div className="example-note">You're viewing an example wishlist. Try reserving a gift!</div>}
    {!list ? <div className="center-state">{error ? <><Empty title="Wishlist unavailable" description={error} /><Button onClick={() => navigate("/")}>Return home</Button></> : <p>Opening wishlist…</p>}</div> : <Wishlist list={visibleList} owner={owner} onClaim={claim} busyId={busy} message={message} onShare={list.guest?null:share} />}
  </div>;
}
