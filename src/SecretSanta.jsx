import React, { useEffect, useState } from "react";
import { Calendar, Check, Gift, RotateCcw, Shuffle, Wallet, X } from "lucide-react";
import { api } from "./api.js";
import { Button, Field, Initials, Message } from "./ui.jsx";

function recipientName(santa) {
  const recipient = santa?.myRecipient;
  return [recipient?.firstName, recipient?.lastName].filter(Boolean).join(" ") || "";
}

function SummaryLine({ icon: Icon, label, value }) {
  if (!value) return null;
  return <p className="santa-summary-line"><Icon size={15} /> <span>{label}</span> <strong>{value}</strong></p>;
}

export function SecretSanta({ handle, navigate }) {
  const [santa, setSanta] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState("Secret Santa");
  const [budget, setBudget] = useState("");
  const [deadline, setDeadline] = useState("");
  const [message, setMessage] = useState("");
  const [exclusions, setExclusions] = useState([]);

  const path = "/groups/" + encodeURIComponent(handle) + "/secret-santa";

  async function load() {
    try {
      const result = await api(path);
      setSanta(result.santa);
      setTitle(result.santa.title || "Secret Santa");
      setBudget(result.santa.budget == null ? "" : String(result.santa.budget));
      setDeadline(result.santa.deadline || "");
      setMessage(result.santa.message || "");
      setExclusions(result.santa.exclusions || []);
      setError("");
    } catch (err) { setError(err.message); }
  }
  useEffect(() => { load(); }, [handle]);

  const canManage = Boolean(santa?.canManage);
  const drawn = santa?.status === "drawn";
  const hasDraw = Boolean(santa && santa.status !== "none");
  const eligible = santa?.eligible || [];

  function toggleExclusion(a, b) {
    const key = [a, b].sort().join(":");
    setExclusions(current => current.some(pair => [pair[0], pair[1]].sort().join(":") === key)
      ? current.filter(pair => [pair[0], pair[1]].sort().join(":") !== key)
      : [...current, [a, b].sort()]);
  }
  async function save(event) {
    event.preventDefault();
    setBusy("save"); setError(""); setNotice("");
    try {
      const result = await api(path, {
        method: "PUT",
        body: {
          title, budget: budget === "" ? null : Number(budget), deadline, message, exclusions,
        },
      });
      setSanta(result.santa);
      setEditing(false);
      setNotice("Secret Santa setup saved.");
    } catch (err) { setError(err.message); }
    finally { setBusy(""); }
  }

  async function draw() {
    setBusy("draw"); setError(""); setNotice("");
    try {
      const result = await api(path + "/draw", { method: "POST" });
      setSanta(result.santa);
      setNotice("Names drawn! Your recipient is below — keep it secret.");
    } catch (err) { setError(err.message); }
    finally { setBusy(""); }
  }

  async function reset() {
    setBusy("reset"); setError(""); setNotice("");
    try {
      const result = await api(path + "/reset", { method: "POST" });
      setSanta(result.santa);
      setNotice("Draw reset. Names are hidden again until you draw.");
    } catch (err) { setError(err.message); }
    finally { setBusy(""); }
  }

  if (!santa && !error) return null;
  if (!santa && error) return <Message error>{error}</Message>;

  if (!hasDraw) {
    if (!canManage) return null;
    return <section className="santa-card">
      <div className="santa-card-head">
        <span className="empty-icon"><Gift size={26} /></span>
        <div><h2>Secret Santa</h2><p>Run a hidden gift draw for this group. Everyone picks one published wishlist, and nobody draws themselves.</p></div>
      </div>
      <Button onClick={() => setEditing(true)}><Gift size={17} /> Set up Secret Santa</Button>
      {editing && <SecretSantaEditor onCancel={() => setEditing(false)} onSubmit={save} busy={busy} title={title} setTitle={setTitle} budget={budget} setBudget={setBudget} deadline={deadline} setDeadline={setDeadline} message={message} setMessage={setMessage} exclusions={exclusions} toggleExclusion={toggleExclusion} eligible={eligible} />}
      <Message error>{error}</Message>
      <Message>{notice}</Message>
    </section>;
  }

  return <section className="santa-card">
    <div className="santa-card-head">
      <span className="empty-icon"><Gift size={26} /></span>
      <div>
        <h2>{santa.title}</h2>
        <p>{drawn ? "Names have been drawn. Only you can see your recipient." : "Getting ready. The organizer will draw names soon."}</p>
      </div>
      <span className={"santa-badge " + (drawn ? "drawn" : "")}>{drawn ? "Drawn" : "Setting up"}</span>
    </div>
    <div className="santa-summary">
      <SummaryLine icon={Wallet} label="Gift budget" value={santa.budget == null ? "" : "$" + santa.budget} />
      <SummaryLine icon={Calendar} label="Deadline" value={santa.deadline ? new Date(santa.deadline + "T12:00:00").toLocaleDateString("en", { month: "long", day: "numeric", year: "numeric" }) : ""} />
      {santa.message && <p className="santa-note">{santa.message}</p>}
    </div>
    {drawn && santa.isParticipant && santa.myRecipient ? (
      <div className="santa-reveal">
        <p className="santa-reveal-label">You’re buying for</p>
        <div className="santa-reveal-person">
          <Initials name={recipientName(santa)} />
          <div>
            <h3>{recipientName(santa)}</h3>
            {santa.myRecipient.title && <p>{santa.myRecipient.title}</p>}
          </div>
        </div>
        <Button onClick={() => navigate("/w/" + encodeURIComponent(santa.myRecipient.slug))}><Gift size={16} /> Browse their wishlist <span aria-hidden="true">→</span></Button>
      </div>
    ) : drawn && !santa.isParticipant ? (
      <p className="santa-summary-line">This draw was made from wishlists published at draw time. Your wishlist wasn’t in it.</p>
    ) : canManage ? (
      <p className="santa-summary-line">{eligible.length} {eligible.length === 1 ? "published wishlist" : "published wishlists"} in the draw. Draw when everyone is ready.</p>
    ) : (
      <p className="santa-summary-line">Keep an eye out — you’ll see your recipient here once names are drawn.</p>
    )}
    <Message error>{error}</Message>
    <Message>{notice}</Message>
    {canManage && (
      <div className="santa-actions">
        {editing ? (
          <SecretSantaEditor onCancel={() => setEditing(false)} onSubmit={save} busy={busy} title={title} setTitle={setTitle} budget={budget} setBudget={setBudget} deadline={deadline} setDeadline={setDeadline} message={message} setMessage={setMessage} exclusions={exclusions} toggleExclusion={toggleExclusion} eligible={eligible} />
        ) : (
          <>
            <Button variant="secondary" onClick={() => setEditing(true)}>Edit setup</Button>
            {drawn ? (
              <Button variant="danger" disabled={busy === "reset"} onClick={reset}><RotateCcw size={16} /> {busy === "reset" ? "Resetting…" : "Reset draw"}</Button>
            ) : (
              <Button disabled={busy === "draw" || eligible.length < 2} onClick={draw}><Shuffle size={16} /> {busy === "draw" ? "Drawing…" : "Draw names"}</Button>
            )}
          </>
        )}
      </div>
    )}
  </section>;
}

function SecretSantaEditor({ onCancel, onSubmit, busy, title, setTitle, budget, setBudget, deadline, setDeadline, message, setMessage, exclusions, toggleExclusion, eligible }) {
  return <form className="santa-editor form-stack" onSubmit={onSubmit}>
    <Field label="Title" hint="Shown to the group, for example “Holiday Secret Santa”."><input required maxLength={60} value={title} onChange={event => setTitle(event.target.value)} /></Field>
    <div className="form-row">
      <Field label="Gift budget (optional)" hint="A suggested amount, in dollars."><input inputMode="decimal" min="0" max="1000000" step="0.01" value={budget} onChange={event => setBudget(event.target.value)} placeholder="25" /></Field>
      <Field label="Deadline (optional)" hint="By when gifts should be ready."><input type="date" value={deadline} onChange={event => setDeadline(event.target.value)} /></Field>
    </div>
    <Field label="Note for participants (optional)"><textarea maxLength={500} rows={3} value={message} onChange={event => setMessage(event.target.value)} placeholder="Anything everyone should know — pickup, reveal day, wrapping…" /></Field>
    <fieldset className="santa-exclusions">
      <legend>Pairs who shouldn’t draw each other</legend>
      <p className="field-hint">Optional — couples, partners, or anyone who already buys for each other. Nobody ever draws themselves.</p>
      {eligible.length < 2 ? <p className="field-hint">At least two published wishlists are needed before exclusions apply.</p> : (
        <div className="santa-exclusion-list">
          {eligible.flatMap((member, index) => eligible.slice(index + 1).map(other => (
            <button type="button" key={member.accountId + ":" + other.accountId} aria-pressed={isExcludedSafe(member, other, exclusions)}
              className={"santa-exclusion " + (isExcludedSafe(member, other, exclusions) ? "selected" : "")}
              onClick={() => toggleExclusion(member.accountId, other.accountId)}>
              {isExcludedSafe(member, other, exclusions) ? <X size={13} /> : <Check size={13} />} {member.firstName} &amp; {other.firstName}
            </button>
          )))}
        </div>
      )}
    </fieldset>
    <div className="form-actions">
      <Button variant="secondary" type="button" onClick={onCancel}>Cancel</Button>
      <Button type="submit" disabled={busy === "save"}>{busy === "save" ? "Saving…" : "Save setup"}</Button>
    </div>
  </form>;
}

function isExcludedSafe(a, b, exclusions) {
  const key = [a.accountId, b.accountId].sort().join(":");
  return exclusions.some(pair => [pair[0], pair[1]].sort().join(":") === key);
}
