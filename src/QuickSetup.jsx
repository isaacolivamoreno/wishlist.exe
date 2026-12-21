import React from "react";
import { ArrowRight, Check, Palette, Sparkles } from "lucide-react";
import { budgetLabel, drinks, giftTypes, hobbies, occasions } from "../shared/model.js";
import { Button, ChipGroup, Field, GiftIcon, WindowBar } from "./ui.jsx";

export default function QuickSetup({ profile, setProfile, suggestions, excluded, setExcluded, busy, onFinish, onCustomize }) {
  const selected = suggestions.filter(gift => !excluded.includes(gift.name));
  function set(key, value) {
    setProfile({ ...profile, [key]: value });
  }
  function toggle(name) {
    setExcluded(old => old.includes(name) ? old.filter(entry => entry !== name) : [...old, name]);
  }
  return <div className="onboarding quick-setup">
    <section className="window-panel">
      <WindowBar title="Quick wishlist" as="h1" meta="about 1 minute"/>
      <div className="quick-setup-body">
        <div className="quick-intro"><h2>A few things you love.</h2><p>Pick what feels like you. We’ll suggest gifts you can add right away.</p></div>
        <fieldset>
          <legend>Your interests</legend>
          <ChipGroup options={hobbies} multiple limit={12} value={profile.hobbies} onChange={value => set("hobbies", value)}/>
        </fieldset>
        {profile.hobbies.includes("Music") && <Field label="Discogs link (optional)"><input value={profile.discogs} type="url" placeholder="https://www.discogs.com/user/…" onChange={event => set("discogs", event.target.value)}/></Field>}
        <fieldset>
          <legend>Gifts you enjoy</legend>
          <ChipGroup options={giftTypes} multiple value={profile.giftTypes} onChange={value => set("giftTypes", value)}/>
        </fieldset>
        <fieldset>
          <legend>Coffee or tea?</legend>
          <ChipGroup options={drinks} value={profile.drink} onChange={value => set("drink", value)}/>
        </fieldset>
        <Field label="What's the occasion?"><select value={profile.occasion} onChange={event => set("occasion", event.target.value)}>{occasions.map(occasion => <option key={occasion}>{occasion}</option>)}</select></Field>
      </div>
    </section>
    <section className="window-panel">
      <WindowBar title="Suggested gift ideas" meta={selected.length + " selected"}/>
      <div className="quick-setup-body">
        <div className="quick-suggestion-heading">
          <p>{suggestions.length ? "Keep the ideas you like. Tap any card to deselect it." : "Your wishlist already has these suggestions. You can add more gifts in your editor."}</p>
          {suggestions.length > 0 && <button type="button" className="subtle-link" onClick={() => setExcluded(selected.length ? suggestions.map(gift => gift.name) : [])}>{selected.length ? "Deselect all" : "Select all"}</button>}
        </div>
        <div className="suggestion-grid quick-suggestions">{suggestions.map(gift => {
          const chosen = !excluded.includes(gift.name);
          return <button type="button" className={"suggestion-card quick-choice" + (chosen ? " selected" : "")} key={gift.name} aria-pressed={chosen} onClick={() => toggle(gift.name)}>
            <span className="suggestion-icon"><GiftIcon category={gift.category} size={24}/></span>
            <span><strong>{gift.name}</strong><small>{budgetLabel(gift.budget, profile.currency)}</small></span>
            <span className="quick-check">{chosen && <Check size={15}/>}</span>
          </button>;
        })}</div>
      </div>
    </section>
    <div className="onboard-bottom quick-finish">
      <Button variant="secondary" disabled={busy} onClick={onCustomize}><Palette size={17}/> Customize first</Button>
      <Button disabled={busy} onClick={() => onFinish(selected.map(gift => gift.name))}><Sparkles size={17}/>{busy ? "Creating…" : selected.length ? "Add " + selected.length + (selected.length === 1 ? " idea" : " ideas") + " & finish" : "Finish setup"} <ArrowRight size={17}/></Button>
    </div>
    <p className="field-hint">You can add more questions, colors and photos after setup.</p>
  </div>;
}
