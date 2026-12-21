import React, { useState } from "react";
import { ArrowRight, ArrowUpRight, Check, Coffee, EyeOff, Gift, Heart, Link2, Palette, Sparkles } from "lucide-react";
import { defaultTheme, themes, themeStyles } from "../shared/model.js";
import { Brand, Button, GiftIcon, Initials, WindowBar, SwatchStrip } from "./ui.jsx";
import { demoList } from "./demo.js";
import { photoUrl } from "./api.js";
import { GroupFinder } from "./Groups.jsx";

function ThemeMini({ preset, active = false, onClick }) {
  const theme = { ...defaultTheme, id: preset.id, accent: preset.accent, secondary: preset.secondary };
  return <button type="button" className={"theme-mini theme-" + preset.id + (active ? " selected" : "")} onClick={onClick} aria-pressed={active}>
    <div className="mini-paper" style={themeStyles(theme)}>
      <div className="mini-top"><span className="mini-avatar">{demoList.profile.displayName[0]}</span><div><strong>My wishlist</strong><span>Little things I love</span></div></div>
      <div className="mini-items"><span><Gift size={14}/></span><span><Coffee size={14}/></span><span><Heart size={14}/></span></div>
      <span className="mini-bar"></span>
    </div>
    <div className="mini-label"><strong>{preset.name}</strong>{active && <Check size={14} />}</div>
  </button>;
}

export default function Home({ navigate, signedIn }) {
  const [preset, setPreset] = useState(themes[0]);
  const theme = { ...defaultTheme, id: preset.id, accent: preset.accent, secondary: preset.secondary };
  return <div className="home">
    <header className="site-header"><Brand navigate={navigate} /><nav aria-label="Main navigation"><a href="/groups" onClick={event=>{event.preventDefault();navigate("/groups");}}>Find a group</a><a href="/example" onClick={event => { event.preventDefault(); navigate("/example"); }}>Example list</a><Button variant="quiet" onClick={() => navigate(signedIn ? "/studio" : "/login")}>{signedIn ? "My dashboard" : "Log in"}</Button><Button onClick={() => navigate(signedIn ? "/studio" : "/groups/new")}>{signedIn ? "My wishlist" : "Create group"} <ArrowRight size={16} /></Button></nav></header>
    <main className="home-main">
      <section className="home-hero">
        <div className="hero-copy">
          <p className="home-eyebrow">wishlist.exe / create a list</p>
          <h1>Your wishlist.<br/>Your style.</h1>
          <p>Make a personalized wishlist or create a group for friends and family. Add the things you love and keep gifts a surprise.</p>
          <div className="hero-actions"><Button onClick={() => navigate("/groups/new")}>Create a group <ArrowRight size={18}/></Button><Button variant="secondary" onClick={() => navigate(signedIn ? "/studio" : "/create")}>{signedIn ? "Open my wishlist" : "Personal wishlist"} <ArrowRight size={16}/></Button><button className="subtle-link" onClick={()=>navigate("/groups")}>Find my group</button></div>
          <p className="hero-foot"><span><Check size={15} /> Free to create</span><span><EyeOff size={16} /> No gift spoilers</span></p>
        </div>
        <div className="hero-preview">
          <div className="preview-window">
            <div className="preview-toolbar"><span className="window-circles"><i/><i/><i/></span><span>wishlist / {demoList.profile.displayName.toLowerCase()}</span><button type="button" aria-label="Open example wishlist" onClick={() => navigate("/example")}><ArrowUpRight size={15}/></button></div>
            <div className={"mini-wishlist theme-" + preset.id} style={themeStyles(theme)}>
              <div className="mini-wishlist-heading"><div><span className="occasion">wishlist.exe / birthday</span><h2>{demoList.profile.title}</h2><p>Slow mornings, little adventures and thoughtful things.</p></div></div>
              <div className="mini-preferences"><span><Coffee size={15} /> Coffee lover</span><span><Heart size={15} /> Handmade gifts</span><span><Sparkles size={15} /> Experiences</span></div>
              <div className="mini-subheading"><strong>Gift ideas</strong><span>Under $50</span></div>
              <div className="hero-gifts">{[demoList.items[0], demoList.items[1]].map(gift => <div className="hero-gift" key={gift.id}><div className="hero-gift-photo">{gift.image ? <img src={photoUrl(gift.image)} alt={gift.name}/> : <GiftIcon category={gift.category} size={40}/>}</div><div className="hero-gift-body"><small>{gift.category}</small><strong>{gift.name}</strong><span>{gift.price ? "$" + gift.price.toFixed(2) : "Under $25"}</span><span className="hero-claim"><Gift size={13}/> Claim gift</span></div></div>)}</div>
            </div>
          </div>
          <button className="example-preview-link" onClick={()=>navigate("/example")}>Open example wishlist <ArrowUpRight size={15}/></button>
        </div>
      </section>
      <GroupFinder navigate={navigate}/>
      <section className="theme-section window-panel">
        <WindowBar title="Themes & colors" meta="customizable"/><div className="section-intro"><div><h2>Pick your own style.</h2><p>Choose a theme, then change its accents and colors.</p></div></div>
        <div className="theme-minis">{themes.map(item => <ThemeMini key={item.id} preset={item} active={preset.id === item.id} onClick={() => setPreset(item)}/>)}</div>
      </section>
      <section className="how-section window-panel"><WindowBar title="Make your wishlist"/><h2>A little help choosing the right gift.</h2><div className="feature-grid"><article><span><Palette size={25}/></span><h3>Make it personal</h3><p>Choose a theme, accent colors, photos and the things that feel like you.</p></article><article><span><Heart size={25}/></span><h3>Share what you love</h3><p>Simple questions about your routines, hobbies and tastes help friends find a meaningful gift.</p></article><article><span><Gift size={25}/></span><h3>Save the surprise</h3><p>Gift-givers reserve items anonymously. You never receive claim notifications.</p></article></div><Button onClick={() => navigate(signedIn ? "/studio" : "/create")}>Create a wishlist <ArrowRight size={17}/></Button></section>
    </main>
    <footer className="site-footer"><Brand navigate={navigate} /><a href="/privacy" onClick={event=>{event.preventDefault();navigate("/privacy");}}>Privacy</a><a href="/example" onClick={event => {event.preventDefault();navigate("/example");}}>Example wishlist</a></footer>
  </div>;
}
