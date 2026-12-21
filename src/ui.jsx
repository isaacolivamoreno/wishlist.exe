import React, { useState } from "react";
import { ArrowUpRight, BookOpen, Camera, Check, Coffee, Gift, Heart, Laptop, Leaf, Map, Music, Palette, Shirt, Sparkles, UploadCloud, X } from "lucide-react";
import { photoUrl, uploadPhoto } from "./api.js";

export function Brand({ navigate }) {
  return <a className="brand" href="/" onClick={navigate ? event => { event.preventDefault(); navigate("/"); } : undefined}><img className="brand-app-icon" src="/app-icon-192.png?v=2" width="28" height="28" alt="" />wishlist<span className="brand-dot">.exe</span></a>;
}

export function Button({ children, className = "", variant = "primary", ...props }) {
  return <button className={"button button-" + variant + " " + className} {...props}>{children}</button>;
}

export function Field({ label, hint, children, className = "" }) {
  return <label className={"field " + className}><span className="field-label">{label}</span>{children}{hint && <span className="field-hint">{hint}</span>}</label>;
}

export function Message({ children, error = false }) {
  if (!children) return null;
  return <p className={"message " + (error ? "error" : "success")} role={error ? "alert" : "status"}>{children}</p>;
}

export function ChipGroup({ options, value, onChange, multiple = false, limit = Infinity }) {
  return <div className="chips">{options.map(option => {
    const selected = multiple ? value.includes(option) : value === option;
    return <button type="button" aria-pressed={selected} className={"chip " + (selected ? "selected" : "")} key={option} onClick={() => {
      if (!multiple) onChange(selected ? "" : option);
      else if (selected) onChange(value.filter(entry => entry !== option));
      else if (value.length < limit) onChange([...value, option]);
    }}>{selected && <Check size={14} />} {option}</button>;
  })}</div>;
}

export function GiftIcon({ category, size = 29 }) {
  const icons = {
    "Food & drink": Coffee, "Art & hobbies": Palette, "Books & music": BookOpen,
    "Clothing & style": Shirt, "Home & living": Leaf, "Outdoors & fitness": Map,
    "Tech": Laptop, "Experiences": Sparkles, "Other": Gift,
  };
  const Icon = icons[category] || Gift;
  return <Icon size={size} strokeWidth={1.5} />;
}

export function PhotoPicker({ value, onChange, label = "Gift photo" }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function handle(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setBusy(true);
    setError("");
    try { onChange(await uploadPhoto(file)); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  return <div className="photo-picker">
    {value ? <div className="photo-thumb"><img src={photoUrl(value)} alt="Uploaded photo" /><button type="button" className="icon-button photo-remove" onClick={() => onChange("")} aria-label="Remove photo"><X size={16} /></button></div> : null}
    <label className={"upload-button " + (busy ? "busy" : "")}><UploadCloud size={18} /><span>{busy ? "Uploading…" : value ? "Replace photo" : "Upload a photo"}</span><input type="file" accept="image/*" aria-label={label} disabled={busy} onChange={handle} /></label>
    <Message error>{error}</Message>
  </div>;
}

export function Empty({ title, description, action }) {
  return <div className="empty-state"><span className="empty-icon"><Gift size={28} /></span><h3>{title}</h3><p>{description}</p>{action}</div>;
}

export function Initials({ name = "", ...props }) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map(word => word[0]?.toUpperCase()).join("") || "?";
  return <span className="initials" {...props}>{initials}</span>;
}

export function WindowBar({ title, meta, className = "", as: Tag = "h2" }) {
  return <div className={"window-bar " + className}><span className="window-lights" aria-hidden="true"><i/><i/><i/></span><Tag>{title}</Tag>{meta !== undefined && <span className="window-meta">{meta}</span>}</div>;
}

export function SwatchStrip({ theme, colors: favorites = [] }) {
  const original = ["#63623c", "#73947d", "#978b78", "#645851", "#d2ccc4", "#595755", "#c79a2b", "#a9482f", "#84969e"];
  const colors = favorites?.length ? [theme.accent,theme.secondary,...favorites] : !theme || theme.id==="linen" ? [theme?.accent||original[0],theme?.secondary||original[1],...original.slice(2)] : [theme.accent,theme.secondary,"color-mix(in srgb,"+theme.accent+" 60%,white)","color-mix(in srgb,"+theme.secondary+" 45%,white)","#d2ccc4","#595755"];
  return <div className="swatch-strip" aria-hidden="true">{colors.map((color, index)=><span key={index} style={{background:color}}/>)}</div>;
}
