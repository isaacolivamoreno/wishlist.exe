import React, { useEffect, useState } from "react";
import { Calendar, Eye, EyeOff, Gift, Plus, RotateCcw, Shuffle, Wallet, X } from "lucide-react";
import { api } from "./api.js";
import { Button, Field, Initials, Message } from "./ui.jsx";

const memberName = member => [member.firstName, member.lastName].filter(Boolean).join(" ");
const pairKey = pair => [...pair].sort().join(":");

function SummaryLine({ icon: Icon, label, value }) {
  if (!value) return null;
  return <p className="santa-summary-line"><Icon size={15} /> <span>{label}</span> <strong>{value}</strong></p>;
}

export function SecretSanta({ handle, navigate }) {
  const [santa, setSanta] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState("");
  const [editing, setEditing] = useState(false);
  const [revealed, setRevealed] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const path = "/groups/" + encodeURIComponent(handle) + "/secret-santa";

  useEffect(() => {
    if (busy) return;
    const controller = new AbortController();
    async function load() {
      try {
        const result = await api(path, { signal: controller.signal });
        if (!controller.signal.aborted) { setSanta(result.santa); setLoadError(""); }
      } catch (err) {
        if (!controller.signal.aborted) { setLoadError(err.message); setRevealed(""); }
      }
    }
    load();
    const timer = window.setInterval(load, 15000);
    window.addEventListener("focus", load);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", load);
    };
  }, [path, busy]);

  useEffect(() => {
    setRevealed("");
    setConfirmation("");
  }, [path, santa?.drawnAt, santa?.status, santa?.myRecipient?.slug]);

  const canManage = Boolean(santa?.canManage);
  const drawn = santa?.status === "drawn";
  const needsReset = santa?.status === "needs-reset";
  const hasDraw = Boolean(santa && santa.status !== "none");
  const eligible = santa?.eligible || [];

  async function mutate(action, details) {
    setBusy(action); setError(""); setNotice(""); setConfirmation(""); setRevealed("");
    try {
      const result = await api(action === "save" ? path : path + "/" + action,
        action === "save" ? { method: "PUT", body: details } : { method: "POST" });
      setSanta(result.santa);
      setEditing(false);
      setNotice({ save: "Secret Santa setup saved.", draw: "Names drawn! Everyone can privately reveal their recipient.", reset: "Draw reset. Previous assignments have been cleared." }[action]);
    } catch (err) { setError(err.message); }
    finally { setBusy(""); }
  }

  function openEditor() {
    setError(""); setNotice(""); setConfirmation(""); setEditing(true);
  }

  if (!santa) return loadError ? <Message error>{loadError}</Message> : null;
  if (!hasDraw && !canManage) return null;

  const recipient = santa.myRecipient;
  const revealKey = recipient ? `${santa.drawnAt}:${recipient.slug}` : "";
  const recipientVisible = drawn && recipient && revealed === revealKey && !loadError;
  const locked = drawn || needsReset;
  return <section className="santa-card">
    <div className="santa-card-head">
      <span className="empty-icon"><Gift size={26} /></span>
      <div>
        <h2>{santa.title}</h2>
        <p>{!hasDraw ? "Run a hidden gift draw for this group. Everyone gets a published wishlist, and nobody draws themselves." : drawn ? "Names have been drawn. Each participant can privately reveal their recipient." : needsReset ? "The participant list has changed since names were drawn." : "Getting ready. The organizer will draw names soon."}</p>
      </div>
      {hasDraw && <span className={"santa-badge " + (locked ? "drawn" : "")}>{needsReset ? "Reset needed" : drawn ? "Drawn" : "Setting up"}</span>}
    </div>
    {hasDraw && <div className="santa-summary">
      <SummaryLine icon={Wallet} label="Gift budget" value={santa.budget == null ? "" : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2, minimumFractionDigits: 0 }).format(santa.budget)} />
      <SummaryLine icon={Calendar} label="Deadline" value={santa.deadline ? new Date(santa.deadline + "T12:00:00").toLocaleDateString("en", { month: "long", day: "numeric", year: "numeric" }) : ""} />
      {santa.message && <p className="santa-note">{santa.message}</p>}
    </div>}
    {needsReset ? <Message error>A participant left, deleted their account or made their wishlist private. The organizer needs to reset the draw before recipients can be revealed.</Message> : drawn && recipient ? (
      <div className="santa-reveal">
        <p className="santa-reveal-label">Your secret recipient</p>
        {recipientVisible ? <>
          <div className="santa-reveal-person">
            <Initials name={memberName(recipient)} />
            <div><h3>{memberName(recipient)}</h3>{recipient.title && <p>{recipient.title}</p>}</div>
          </div>
          <div className="santa-actions">
            <Button onClick={() => navigate("/w/" + encodeURIComponent(recipient.slug))}><Gift size={16} /> Browse their wishlist <span aria-hidden="true">→</span></Button>
            <Button variant="secondary" onClick={() => setRevealed("")}><EyeOff size={16} /> Hide recipient</Button>
          </div>
        </> : <>
          <p>Ready when you are. Reveal your recipient when you have a private moment.</p>
          <div><Button disabled={Boolean(loadError)} onClick={() => setRevealed(revealKey)}><Eye size={16} /> Reveal my recipient</Button></div>
        </>}
      </div>
    ) : drawn ? (
      <p className="santa-summary-line">{santa.signedIn ? "Your wishlist was not included when names were drawn." : "To reveal your recipient, open this group from the browser you joined with or sign into your saved wishlist."}</p>
    ) : hasDraw && canManage ? (
      <p className="santa-summary-line">{eligible.length} {eligible.length === 1 ? "published wishlist" : "published wishlists"} ready for the draw. Draw when everyone is ready.</p>
    ) : hasDraw ? (
      <p className="santa-summary-line">Check back here to reveal your recipient once names are drawn.</p>
    ) : null}
    <Message error>{error || loadError}</Message>
    <Message>{notice}</Message>
    {canManage && (editing ? (
      <SecretSantaEditor santa={santa} locked={locked} busy={busy} onCancel={() => setEditing(false)} onSubmit={details => mutate("save", details)} />
    ) : <>
      <div className="santa-actions">
        <Button variant={hasDraw ? "secondary" : "primary"} disabled={Boolean(busy)} onClick={openEditor}>{hasDraw ? "Edit setup" : <><Gift size={17} /> Set up Secret Santa</>}</Button>
        {hasDraw && (locked ? <Button variant="danger" disabled={Boolean(busy)} onClick={() => setConfirmation("reset")}><RotateCcw size={16} /> {busy === "reset" ? "Resetting…" : "Reset draw"}</Button> : <Button disabled={Boolean(busy) || eligible.length < 2} onClick={() => setConfirmation("draw")}><Shuffle size={16} /> {busy === "draw" ? "Drawing…" : "Draw names"}</Button>)}
      </div>
      {confirmation && <div className="santa-confirm">
        <h3>{confirmation === "draw" ? `Draw names for ${eligible.length} people?` : "Reset everyone's draw?"}</h3>
        <p>{confirmation === "draw" ? "Everyone with a published wishlist will be included. People who join later will have to wait for a new draw." : "This clears every assignment. Remind the group before drawing again, since someone may already have bought a gift."}</p>
        <div className="santa-actions"><Button variant="secondary" onClick={() => setConfirmation("")}>Cancel</Button><Button variant={confirmation === "reset" ? "danger" : "primary"} onClick={() => mutate(confirmation)}>{confirmation === "draw" ? "Confirm draw" : "Confirm reset"}</Button></div>
      </div>}
    </>)}
  </section>;
}

function SecretSantaEditor({ santa, locked, busy, onCancel, onSubmit }) {
  const [title, setTitle] = useState(santa.title);
  const [budget, setBudget] = useState(santa.budget == null ? "" : String(santa.budget));
  const [deadline, setDeadline] = useState(santa.deadline);
  const [message, setMessage] = useState(santa.message);
  const [exclusions, setExclusions] = useState(santa.exclusions);
  const [first, setFirst] = useState("");
  const [second, setSecond] = useState("");
  const eligible = santa.eligible;
  const names = new Map(eligible.map(member => [member.accountId, memberName(member)]));
  const activePairs = exclusions.filter(pair => pair.every(id => names.has(id)));
  const canAdd = first && second && first !== second && names.has(first) && names.has(second) && activePairs.length < 40 && !activePairs.some(pair => pairKey(pair) === pairKey([first, second]));

  function addPair() {
    setExclusions([...activePairs, [first, second].sort()]);
    setFirst(""); setSecond("");
  }
  function save(event) {
    event.preventDefault();
    onSubmit({ title, budget: budget === "" ? null : Number(budget), deadline, message, ...(locked ? {} : { exclusions: activePairs }) });
  }
  return <form className="santa-editor form-stack" onSubmit={save}>
    <Field label="Title" hint="Shown to the group, for example “Holiday Secret Santa”."><input required maxLength={60} value={title} onChange={event => setTitle(event.target.value)} /></Field>
    <div className="form-row">
      <Field label="Gift budget (optional)" hint="A suggested amount in US dollars."><input type="number" inputMode="decimal" min="0" max="1000000" step="0.01" value={budget} onChange={event => setBudget(event.target.value)} placeholder="25" /></Field>
      <Field label="Deadline (optional)" hint="By when gifts should be ready."><input type="date" value={deadline} onChange={event => setDeadline(event.target.value)} /></Field>
    </div>
    <Field label="Note for participants (optional)"><textarea maxLength={500} rows={3} value={message} onChange={event => setMessage(event.target.value)} placeholder="Pickup, reveal day, wrapping…" /></Field>
    <fieldset className="santa-exclusions" disabled={Boolean(busy)}>
      <legend>Pairs who shouldn’t draw each other</legend>
      <p className="field-hint">{locked ? "Reset the draw before changing pairs." : "Optional. Keep couples or people who already buy for each other apart. Nobody ever draws themselves."}</p>
      {!locked && eligible.length >= 2 && <div className="santa-pair-picker">
        <Field label="First person"><select value={first} onChange={event => { setFirst(event.target.value); if (event.target.value === second) setSecond(""); }}><option value="">Choose someone</option>{eligible.map(member => <option key={member.accountId} value={member.accountId}>{memberName(member)}</option>)}</select></Field>
        <Field label="Second person"><select value={second} onChange={event => setSecond(event.target.value)}><option value="">Choose someone else</option>{eligible.filter(member => member.accountId !== first).map(member => <option key={member.accountId} value={member.accountId}>{memberName(member)}</option>)}</select></Field>
        <Button type="button" variant="secondary" disabled={!canAdd} onClick={addPair}><Plus size={15} /> Add pair</Button>
      </div>}
      {!locked && eligible.length < 2 && <p className="field-hint">At least two published wishlists are needed before exclusions apply.</p>}
      {activePairs.length > 0 && <div className="santa-exclusion-list">
        {activePairs.map(pair => locked ? <span className="santa-exclusion selected" key={pairKey(pair)}>{pair.map(id => names.get(id)).join(" & ")}</span> : <button type="button" key={pairKey(pair)} className="santa-exclusion selected" aria-label={`Remove exclusion for ${pair.map(id => names.get(id)).join(" and ")}`} onClick={() => setExclusions(current => current.filter(other => pairKey(other) !== pairKey(pair)))}>{pair.map(id => names.get(id)).join(" & ")} <X size={13} /></button>)}
      </div>}
      {activePairs.length === 40 && <p className="field-hint">40 exclusion pairs added.</p>}
    </fieldset>
    <div className="form-actions">
      <Button variant="secondary" type="button" disabled={Boolean(busy)} onClick={onCancel}>Cancel</Button>
      <Button type="submit" disabled={Boolean(busy)}>{busy === "save" ? "Saving…" : "Save setup"}</Button>
    </div>
  </form>;
}
