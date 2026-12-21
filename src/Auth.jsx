import React, { useState } from "react";
import { ArrowLeft, ArrowRight, Eye, EyeOff, Gift, ShieldCheck } from "lucide-react";
import { api, copyText } from "./api.js";
import { Brand, Button, Field, Message } from "./ui.jsx";
import { minimumPasswordLength } from "../shared/model.js";

function toSlug(value) {
  return value.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32).replace(/-+$/, "");
}

export default function Auth({ mode, navigate, onAuthenticated }) {
  const create = mode === "create";
  const recover = mode === "recover";
  const [name, setName] = useState("");
  const [handle, setHandle] = useState(new URLSearchParams(location.search).get("who") || "");
  const [handleEdited, setHandleEdited] = useState(false);
  const [password, setPassword] = useState("");
  const [recovery, setRecovery] = useState("");
  const [reveal, setReveal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const title = create ? "Let's make your wishlist." : recover ? "Recover your wishlist." : "Welcome back.";
  async function submit(event) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const result = await api("/auth/" + (create ? "register" : recover ? "recover" : "login"), { method: "POST", body: { displayName: name, slug: handle, password, recoveryCode: recovery } });
      onAuthenticated(result);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  return <div className="auth-page"><header className="site-header"><Brand navigate={navigate} /><Button variant="quiet" onClick={() => navigate("/")}><ArrowLeft size={16}/> Home</Button></header>
    <main className="auth-layout"><section className="auth-intro"><span className="auth-gift"><Gift size={48} strokeWidth={1.3}/></span><h2>Little details.<br/>Better gifts.</h2><p>Your own page, your own colors, and a little more thought in every gift.</p><div className="auth-illustration"><div><span>01</span> Choose your favorite colors.</div><div><span>02</span> Share what makes you, you.</div><div><span>03</span> Keep gifts a surprise.</div></div></section>
    <section className="auth-card"><h1>{title}</h1><p>{create ? "Start with a name and a link. You'll personalize your page next." : recover ? "Use the recovery code saved when you created your wishlist." : "Sign in to edit your page in Surprise Mode."}</p>
      <form onSubmit={submit}>
        {create && <Field label="Your name"><input autoComplete="nickname" value={name} maxLength={60} required placeholder="Irene" onChange={event => { setName(event.target.value); if (!handleEdited) setHandle(toSlug(event.target.value)); }}/></Field>}
        <Field label={create ? "Your wishlist link" : "Wishlist link or username"} hint={create ? "3 to 32 letters, numbers or hyphens." : undefined}><div className="slug-input"><span>/w/</span><input autoComplete="username" placeholder="irene" required value={handle} maxLength={32} onChange={event => {setHandleEdited(true);setHandle(toSlug(event.target.value));}} /></div></Field>
        {recover && <Field label="Recovery code"><input autoComplete="off" value={recovery} required onChange={event => setRecovery(event.target.value)} placeholder="Your saved recovery code"/></Field>}
        <Field label={recover ? "New password" : "Password"} hint={create || recover ? "At least " + minimumPasswordLength + " characters." : undefined}><div className="password-field"><input type={reveal ? "text" : "password"} required minLength={create || recover ? minimumPasswordLength : undefined} maxLength={128} value={password} onChange={event => setPassword(event.target.value)} autoComplete={create || recover ? "new-password" : "current-password"}/><button type="button" className="icon-button" aria-label={reveal ? "Hide password" : "Show password"} onClick={() => setReveal(!reveal)}>{reveal ? <EyeOff size={20}/> : <Eye size={20}/>}</button></div></Field>
        <Message error>{error}</Message>
        <Button type="submit" disabled={busy} className="full-width">{busy ? "Please wait…" : create ? "Create my wishlist" : recover ? "Reset password" : "Sign in"} <ArrowRight size={18}/></Button>
        {create && <p className="auth-hint"><ShieldCheck size={17} /> Your password protects your editor. Your public wishlist link is shareable.</p>}
        <p className="field-hint"><a className="subtle-link" href="/privacy" target="_blank" rel="noopener noreferrer">Privacy policy</a></p>
      </form>
      <div className="auth-links">{create ? <p>Already have a wishlist? <button onClick={() => navigate("/login")}>Log in</button></p> : <><p>New here? <button onClick={() => navigate("/create")}>Create a wishlist</button></p>{!recover && <button onClick={() => navigate("/recover")}>Forgot your password?</button>}{recover && <button onClick={() => navigate("/login")}>Back to sign in</button>}</>}</div>
    </section></main></div>;
}

export function RecoveryDialog({ code, close }) {
  const [copied, setCopied] = useState(false);
  return <div className="modal-backdrop"><section className="modal recovery-modal" role="dialog" aria-modal="true" aria-labelledby="recovery-title"><span className="empty-icon"><ShieldCheck size={28}/></span><h2 id="recovery-title">Save your recovery code.</h2><p>Keep this in a safe place. You'll need it if you forget your password.</p><div className="recovery-code"><code>{code}</code><Button variant="secondary" onClick={async () => setCopied(await copyText(code))}>{copied ? "Copied" : "Copy code"}</Button></div><Button className="full-width" onClick={close}>I've saved it <ArrowRight size={18}/></Button></section></div>;
}
