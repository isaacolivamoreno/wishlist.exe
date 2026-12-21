import React, { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Check, ChevronRight, ClipboardList, EyeOff, Gift, Globe, Link2, LogOut, Palette, Pencil, Pin, Plus, Settings, Sparkles, Trash2, UserRound, Users } from "lucide-react";
import { defaultItem, priceLabel, budgetLabel, themeStyles, draftSessionDays, quickGiftSuggestions } from "../shared/model.js";
import { api, copyText, photoUrl, shareUrl } from "./api.js";
import { Brand, Button, Empty, Field, GiftIcon, Message, WindowBar, SwatchStrip } from "./ui.jsx";
import { ItemEditor, ProfileEditor, QuestionsEditor, StyleEditor, Suggestions } from "./Editors.jsx";
import { Wishlist } from "./Wishlist.jsx";
import Pinterest from "./Pinterest.jsx";
import { GroupsEditor, UpgradeDialog } from "./Groups.jsx";
import { RecoveryDialog } from "./Auth.jsx";
import QuickSetup from "./QuickSetup.jsx";

const tabs = [
  { id: "gifts", name: "Gift ideas", icon: Gift },
  { id: "profile", name: "Page details", icon: UserRound },
  { id: "questions", name: "About you", icon: ClipboardList },
  { id: "style", name: "Theme & colors", icon: Palette },
  { id: "groups", name: "Family & friends", icon: Users },
  { id: "pinterest", name: "Pinterest Beta", icon: Pin },
  { id: "preview", name: "Surprise preview", icon: EyeOff },
  { id: "account", name: "Account", icon: Settings },
];

function PanelHeader({ title, subtitle, children }) {
  return <section className="panel-heading"><WindowBar title={title} as="h1"/><div className="panel-heading-body">{subtitle && <p>{subtitle}</p>}{children}</div></section>;
}

function AccountPanel({ list, change, navigate, onLogout, onUpgrade }) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function remove(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try { await api("/me", { method: "DELETE", body: list.guest ? { confirm: password } : { password } }); onLogout(); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  return <section><PanelHeader title={list.draft ? "Your draft" : "Your account"} subtitle="Manage visibility and access to your page."/><div className="settings-card"><h3>Wishlist visibility</h3><p>{list.published ? "Anyone with the shared link can visit your wishlist." : "Your wishlist is a draft. Only you can see it."}</p><Button variant="secondary" onClick={list.draft ? onUpgrade : () => change({ published: !list.published })}>{list.draft ? "Create an account to publish" : list.published ? "Unpublish wishlist" : "Publish wishlist"} <Globe size={16}/></Button></div><div className="settings-card"><h3>{list.guest?"Keep your wishlist":"Your page link"}</h3>{list.guest?<><p>{list.draft ? "Create a username and password to keep this draft and get a permanent sharing link." : "Save an account to use this list in more groups or share it separately."}</p><Button onClick={onUpgrade}>Save as an account</Button></>:<><p className="page-link">{shareUrl(list.slug)}</p><Button variant="secondary" onClick={() => copyText(shareUrl(list.slug))}>Copy link <Link2 size={16}/></Button></>}</div><div className="settings-card danger"><h3>Delete wishlist</h3><p>Permanently removes your page, gifts and account.</p>{!confirm ? <Button variant="danger" onClick={() => setConfirm(true)}>Delete my wishlist</Button> : <form className="form-stack" onSubmit={remove}><Field label={list.guest?"Type DELETE to confirm":"Confirm with your password"}><input type={list.guest?"text":"password"} value={password} required onChange={event => setPassword(event.target.value)} autoComplete="current-password"/></Field><Message error>{error}</Message><div className="form-actions"><Button variant="secondary" type="button" onClick={() => setConfirm(false)}>Cancel</Button><Button variant="danger" disabled={busy} type="submit">{busy ? "Deleting…" : "Delete permanently"}</Button></div></form>}</div><div className="settings-card"><Button variant="quiet" onClick={list.guest?onUpgrade:onLogout}><LogOut size={17}/> {list.guest ? "Save my wishlist" : "Sign out"}</Button></div></section>;
}

function Onboarding({ list, update, theme, setTheme, profile, setProfile, onFinish, onQuickFinish, setEditor, quickBusy, guided, setGuided, quickSuggestions, excludedIdeas, setExcludedIdeas }) {
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const steps = ["Make it yours", "A little about you", "Your gift ideas"];
  async function next() {
    setBusy(true);
    setError("");
    try {
      if (step === 0) { await update({ theme }); setStep(1); }
      else if (step === 1) { await update({ profile }); setStep(2); }
      else { const updated = await update({ onboarded: true }); onFinish(updated); }
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  if (!guided) return <QuickSetup profile={profile} setProfile={setProfile} suggestions={quickSuggestions} excluded={excludedIdeas} setExcluded={setExcludedIdeas} busy={quickBusy} onFinish={onQuickFinish} onCustomize={() => {setGuided(true);window.scrollTo({top:0});}}/>;
  return <div className="onboarding">
    <div className="onboard-steps">{steps.map((label, index) => <div key={label} className={step === index ? "current" : step > index ? "done" : ""}><span>{step > index ? <Check size={16}/> : index + 1}</span><strong>{label}</strong></div>)}</div>
    {step === 0 && <><PanelHeader title="Make your page yours." subtitle="Play with colors and layouts. You can change everything later."/><StyleEditor value={theme} onChange={setTheme} profile={profile}/></>}
    {step === 1 && <><PanelHeader title="A little about you." subtitle="Help gift-givers find something thoughtful. Answer as many or as few as you'd like."/><QuestionsEditor value={profile} onChange={setProfile}/></>}
    {step === 2 && <><PanelHeader title="Add a few gift ideas." subtitle="Include specific things you want, general ideas, or experiences."/>{list.items.length > 0 && <div className="quick-added">{list.items.map(item => <span key={item.id}><Check size={15}/>{item.name}</span>)}</div>}<Suggestions profile={list.profile} items={list.items} onPick={setEditor}/><Button variant="secondary" onClick={() => setEditor(defaultItem)}><Plus size={18}/> Add a gift</Button><p className="field-hint">You can add more gifts anytime in your dashboard.</p></>}
    <Message error>{error}</Message><div className="onboard-bottom"><Button variant="secondary" disabled={busy} onClick={() => step === 0 ? setGuided(false) : setStep(step - 1)}><ArrowLeft size={17}/> {step === 0 ? "Quick setup" : "Back"}</Button><Button disabled={busy} onClick={next}>{busy ? "Saving…" : step === 2 ? "Finish setup" : "Continue"} <ArrowRight size={18}/></Button></div><button type="button" className="subtle-link" disabled={busy} onClick={async () => {setBusy(true);try {const updated = await update({ theme, profile, onboarded: true });onFinish(updated);}catch(err){setError(err.message);}finally{setBusy(false);}}}>Skip setup and go to dashboard</button>
  </div>;
}

export default function Studio({ initialList, navigate, onLogout, onUpgradeAccount }) {
  const [list, setList] = useState(initialList || null);
  const [loading, setLoading] = useState(true);
  const pinterestReturn = new URLSearchParams(location.search).has("pinterest");
  const [tab, setTab] = useState(pinterestReturn ? "pinterest" : initialList && !initialList.onboarded ? "setup" : "gifts");
  const [draftProfile, setDraftProfile] = useState(initialList?.profile);
  const [draftTheme, setDraftTheme] = useState(initialList?.theme);
  const [guidedSetup, setGuidedSetup] = useState(false);
  const [excludedIdeas, setExcludedIdeas] = useState([]);
  const [editor, setEditor] = useState(null);
  const [deleteGift, setDeleteGift] = useState(null);
  const [upgrade,setUpgrade]=useState(false);
  const [recoveryCode,setRecoveryCode]=useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api("/me").then(({ list }) => {
      setList(list);setDraftProfile(list.profile);setDraftTheme(list.theme);setTab(pinterestReturn ? "pinterest" : list.onboarded ? "gifts" : "setup");
    }).catch(err => {
      if (err.status === 401) navigate("/login");
      else setError(err.message);
    }).finally(() => setLoading(false));
  }, []);

  function switchTab(id) { setTab(id); setMessage(""); setError(""); window.scrollTo({ top: 0 }); }
  async function update(body) {
    const result = await api("/me", {method: "PATCH", body});
    setList(result.list);
    if (body.profile) setDraftProfile(result.list.profile);
    if (body.theme) setDraftTheme(result.list.theme);
    return result.list;
  }
  async function save(body, success) {
    setBusy(true);setError("");setMessage("");
    try { await update(body); setMessage(success); }
    catch (err) {setError(err.message);}
    finally {setBusy(false);}
  }
  function finishSetup(updated, added) {
    switchTab("gifts");
    if (added) setMessage(added + (added === 1 ? " gift idea" : " gift ideas") + " added. Make changes anytime in your editor.");
    if (updated.draft) setUpgrade(true);
  }
  async function finishQuickSetup(selectedGifts) {
    setBusy(true);setError("");setMessage("");
    try {
      const result = await api("/me/quick-setup", {method:"POST",body:{profile:draftProfile,theme:draftTheme,selectedGifts}});
      setList(result.list);setDraftProfile(result.list.profile);setDraftTheme(result.list.theme);
      finishSetup(result.list, result.added);
    } catch (err) {setError(err.message);}
    finally {setBusy(false);}
  }
  async function requestUpgrade() {
    if (busy) return;
    if (!list.draft) {setUpgrade(true);return;}
    if (tab === "setup" && !guidedSetup) {
      await finishQuickSetup(quickSuggestions.filter(gift => !excludedIdeas.includes(gift.name)).map(gift => gift.name));
      return;
    }
    setBusy(true);setError("");setMessage("");
    try {
      await update({profile:draftProfile || list.profile,theme:draftTheme || list.theme});
      setUpgrade(true);
    } catch (err) {setError(err.message);}
    finally {setBusy(false);}
  }
  async function publish() {
    if(list.draft){await requestUpgrade();return;}
    if(list.guest){switchTab("groups");return;}
    setBusy(true);setError("");setMessage("");
    try {
      if (!list.published) await update({published:true});
      const copied = await copyText(shareUrl(list.slug));
      setMessage(copied ? "Your public wishlist link is copied. Share it with anyone!" : shareUrl(list.slug));
    } catch (err) {setError(err.message);}
    finally {setBusy(false);}
  }
  async function saveGift(gift) {
    const response = await api("/me/items" + (gift.id ? "/" + gift.id : ""), {method: gift.id ? "PATCH" : "POST", body: gift});
    setList(old => ({...old, items: [...old.items.filter(item => item.id !== response.item.id), response.item].sort((a,b) => Number(b.priority) - Number(a.priority))}));
    setEditor(null);
    setMessage(gift.id ? "Gift updated." : "Gift added to your wishlist.");
  }
  async function removeGift() {
    if (!deleteGift) return;
    setBusy(true);setError("");
    try { await api("/me/items/" + deleteGift.id, {method:"DELETE"});setList(old => ({...old,items:old.items.filter(item => item.id !== deleteGift.id)}));setDeleteGift(null);setMessage("Gift removed."); }
    catch(err){setError(err.message);}
    finally{setBusy(false);}
  }
  async function logout() {
    try { await api("/auth/logout", {method:"POST"});onLogout(); }
    catch(err){setError(err.message);}
  }

  if (loading || !list) return <div className="center-state"><Brand navigate={navigate}/><p>{error || "Opening your wishlist…"}</p></div>;
  const activeTheme = list.draft || tab === "style" || tab === "setup" ? draftTheme || list.theme : list.theme;
  const existingGiftNames = new Set(list.items.map(gift => gift.name.toLowerCase()));
  const quickSuggestions = quickGiftSuggestions(draftProfile || list.profile).filter(gift => !existingGiftNames.has(gift.name.toLowerCase()));
  return <div className={"studio theme-frame theme-" + activeTheme.id} style={themeStyles(activeTheme)}>
    <header className="studio-header"><Brand navigate={navigate}/><span className="studio-header-title">{list.profile.displayName}'s wishlist</span><div className="studio-header-actions"><span className={"publish-state " + (list.published ? "live" : "")}><i/>{list.published ? "Published" : "Draft"}</span><Button variant="secondary" onClick={() => switchTab("preview")}><EyeOff size={16}/> Preview</Button><Button disabled={busy} onClick={publish}>{list.draft ? "Save my wishlist" : list.guest ? "Share group" : list.published ? "Copy share link" : "Publish & share"} {list.draft ? <Check size={17}/> : <Link2 size={17}/>}</Button></div></header>
    <div className="studio-layout"><aside className="studio-sidebar"><div className="sidebar-profile"><span className="initials">{list.profile.displayName[0]?.toUpperCase()}</span><div><strong>{list.profile.displayName}</strong><small>{list.draft ? "Temporary draft" : list.guest ? "Group wishlist" : "/w/"+list.slug}</small></div></div><nav aria-label="Wishlist editor">{!list.onboarded && <button className={tab === "setup" ? "active" : ""} onClick={() => switchTab("setup")}><Sparkles size={19}/> Guided setup</button>}{tabs.map(({id,name,icon:Icon}) => <button key={id} className={tab === id ? "active" : ""} onClick={() => switchTab(id)}><Icon size={19}/>{name}</button>)}</nav><div className="sidebar-bottom"><div className="surprise-sidebar"><EyeOff size={20}/><strong>Surprise Mode</strong><p>All claim details stay hidden in your editor.</p></div><button className="logout" onClick={list.guest ? requestUpgrade : logout}><LogOut size={18}/> {list.guest ? "Save my wishlist" : "Sign out"}</button></div></aside>
    <main className="studio-main"><div className="studio-content">
      <Message error>{error}</Message><Message>{message}</Message>
      {list.draft && <div className="draft-notice"><span><strong>Private draft.</strong> Available in this browser for up to {draftSessionDays} days. Save it to keep it and get your own link.</span></div>}
      {tab === "setup" && <Onboarding list={list} update={update} theme={activeTheme} setTheme={setDraftTheme} profile={draftProfile || list.profile} setProfile={setDraftProfile} setEditor={setEditor} onFinish={finishSetup} onQuickFinish={finishQuickSetup} quickBusy={busy} guided={guidedSetup} setGuided={setGuidedSetup} quickSuggestions={quickSuggestions} excludedIdeas={excludedIdeas} setExcludedIdeas={setExcludedIdeas}/>}
      {tab === "gifts" && <><PanelHeader title="Your gift ideas" subtitle="Add things you'd love, including specific products, ideas and experiences."><Button onClick={() => setEditor(defaultItem)}><Plus size={19}/> Add gift</Button></PanelHeader>{list.items.length > 0 ? <div className="editor-gift-list">{list.items.map(item => <article className="editor-gift" key={item.id}><span className="editor-gift-photo">{item.image || item.pin?.image ? <img src={item.image ? photoUrl(item.image) : item.pin.image} alt={item.name}/> : <GiftIcon category={item.category} size={26}/>}</span><div><h3>{item.name}</h3><p>{item.category} · {item.price == null ? budgetLabel(item.budget,list.profile.currency) : priceLabel(item.price,list.profile.currency)}{item.priority ? " · Favorite" : ""}</p></div><div className="editor-gift-actions"><button type="button" className="icon-button" aria-label={"Edit " + item.name} onClick={() => setEditor(item)}><Pencil size={19}/></button><button type="button" className="icon-button" aria-label={"Remove " + item.name} onClick={() => setDeleteGift(item)}><Trash2 size={19}/></button></div></article>)}</div> : <Empty title="Add your first gift" description="Make it easy for someone to choose something you'll enjoy." action={<Button onClick={() => setEditor(defaultItem)}><Plus size={17}/> Add gift</Button>}/>}<Suggestions profile={list.profile} items={list.items} onPick={setEditor}/></>}
      {tab === "profile" && <><PanelHeader title="Page details" subtitle="Make the introduction and inspiration photos yours."/><form onSubmit={event => {event.preventDefault();save({profile:draftProfile},"Page details saved.");}}><ProfileEditor value={draftProfile || list.profile} onChange={setDraftProfile}/><div className="sticky-save"><Button disabled={busy} type="submit">{busy ? "Saving…" : list.draft ? "Apply page details" : "Save page"} <Check size={17}/></Button></div></form></>}
      {tab === "questions" && <><PanelHeader title="A little about you" subtitle="Share clues that will make it easier for friends to find something you love."/><QuestionsEditor value={draftProfile || list.profile} onChange={setDraftProfile}/><div className="sticky-save"><Button disabled={busy} onClick={() => save({profile:draftProfile},"Your answers are saved.")}>{busy ? "Saving…" : list.draft ? "Apply answers" : "Save answers"} <Check size={17}/></Button></div></>}
      {tab === "style" && <><PanelHeader title="Theme & colors" subtitle="Choose a look and personalize both accent colors."/><StyleEditor value={draftTheme || list.theme} onChange={setDraftTheme} profile={list.profile}/><div className="sticky-save"><Button disabled={busy} onClick={() => save({theme:draftTheme},"Theme saved.")}>{busy ? "Saving…" : list.draft ? "Apply theme" : "Save theme"} <Check size={17}/></Button></div></>}
      {tab === "groups" && <GroupsEditor list={list} navigate={navigate} onUpgrade={requestUpgrade}/>}
      {tab === "pinterest" && <Pinterest list={list} update={update} setEditor={setEditor}/>}
      {tab === "preview" && <><PanelHeader title="Your wishlist preview" subtitle="This is your page in Surprise Mode. Every gift looks available to you."/><div className="studio-preview"><Wishlist list={list.draft ? {...list,profile:draftProfile || list.profile,theme:activeTheme} : list} owner preview/></div></>}
      {tab === "account" && <AccountPanel list={list} change={body => save(body,"Visibility updated.")} navigate={navigate} onLogout={logout} onUpgrade={requestUpgrade}/>}
    </div></main></div>
    {upgrade && <UpgradeDialog list={list} close={()=>setUpgrade(false)} onSuccess={result=>{setList(result.list);setDraftProfile(result.list.profile);setDraftTheme(result.list.theme);setUpgrade(false);setRecoveryCode(result.recoveryCode);setMessage(result.list.published ? "Your wishlist is saved. You can now share your personal link." : "Your wishlist is saved! Publish it when you are ready to share.");}}/>}
    {recoveryCode && <RecoveryDialog code={recoveryCode} close={()=>setRecoveryCode("")}/>}
    {editor && <div className="modal-backdrop"><ItemEditor gift={editor} currency={list.profile.currency} onSave={saveGift} onCancel={() => setEditor(null)}/></div>}
    {deleteGift && <div className="modal-backdrop"><section className="modal confirm-dialog" role="dialog" aria-modal="true"><h2>Remove this gift?</h2><p>{deleteGift.name} will be removed from your wishlist.</p><div className="form-actions"><Button variant="secondary" onClick={() => setDeleteGift(null)}>Cancel</Button><Button variant="danger" disabled={busy} onClick={removeGift}>{busy ? "Removing…" : "Remove gift"}</Button></div></section></div>}
  </div>;
}
