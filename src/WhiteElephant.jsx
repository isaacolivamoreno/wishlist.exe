import React, { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowLeftRight, ArrowRight, Check, Gift, Link2, Lock, Maximize, Plus, RotateCcw, Shuffle, Users, X } from "lucide-react";
import { api, copyText } from "./api.js";
import { Brand, Button, Empty, Field, Message, WindowBar } from "./ui.jsx";

const phaseLabels = { none: "", setup: "Setting up", drawn: "Numbers drawn", playing: "In progress", final: "Final exchange", complete: "Finished" };
const gamePath = handle => "/g/" + encodeURIComponent(handle) + "/white-elephant";
const money = value => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 }).format(value);

function useGame(handle, refreshMs) {
  const path = "/groups/" + encodeURIComponent(handle) + "/white-elephant";
  const [game, setGame] = useState(null);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState("");
  const loading = useRef(null);
  const mutating = useRef(false);

  useEffect(() => {
    if (busy) return;
    let active = true;
    async function load() {
      if (mutating.current || document.hidden) return;
      loading.current?.abort();
      const controller = new AbortController();
      loading.current = controller;
      try {
        const result = await api(path, { signal: controller.signal });
        if (active && !controller.signal.aborted) { setGame(result.game); setLoadError(""); }
      } catch (err) {
        if (active && !controller.signal.aborted) setLoadError(err.message);
      }
    }
    load();
    const timer = window.setInterval(load, refreshMs);
    window.addEventListener("focus", load);
    document.addEventListener("visibilitychange", load);
    return () => {
      active = false;
      loading.current?.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", load);
      document.removeEventListener("visibilitychange", load);
    };
  }, [path, busy, refreshMs]);

  async function mutate(action, details = {}, version = game?.version) {
    if (mutating.current || !game) return false;
    mutating.current = true;
    loading.current?.abort();
    setBusy(action); setError("");
    const method = action === "save" ? "PUT" : action === "remove" ? "DELETE" : "POST";
    try {
      const result = await api(method === "POST" ? path + "/" + action : path, { method, body: { ...details, version } });
      setGame(result.game); setLoadError("");
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    } finally { mutating.current = false; setBusy(""); }
  }
  return { game, busy, error, loadError, mutate };
}

export function WhiteElephantCard({ handle, navigate }) {
  const { game } = useGame(handle, 15000);
  if (!game || (game.phase === "none" && !game.canManage)) return null;
  return <section className="santa-card elephant-entry">
    <div className="santa-card-head"><span className="empty-icon"><Shuffle size={24}/></span><div><h2>{game.title}</h2><p>{game.phase === "none" ? "Draw numbers, unwrap gifts, steal and keep score together." : `${game.players.length} players · ${phaseLabels[game.phase]}`}</p></div></div>
    <div><Button onClick={() => navigate(gamePath(handle))}>{game.phase === "none" ? "Set up White Elephant" : "Open game"} <ArrowRight size={16}/></Button></div>
  </section>;
}

function GameRules({ game }) {
  return <details className="elephant-rules" open={game.phase === "none" || game.phase === "setup"}>
    <summary>How to play</summary>
    <ol>
      <li>Everyone brings one wrapped gift{game.budget === null ? "." : ` around ${money(game.budget)}.`}</li>
      <li>Draw a unique number. Player #1 opens the first gift.</li>
      <li>In order, each player opens a wrapped gift or steals one that has already been opened.</li>
      <li>If your gift is stolen, immediately open another gift or steal an eligible gift. You cannot take the same gift straight back.</li>
      <li>A gift locks after {game.stealLimit} {game.stealLimit === 1 ? "steal" : "steals"} and stays with its holder.</li>
      <li>{game.finalExchange ? "When all gifts are opened, player #1 may keep their gift or make one final exchange between unlocked gifts. Then everyone keeps their gifts." : "When all gifts are opened, everyone keeps the gift they are holding."}</li>
    </ol>
  </details>;
}

function GameSetup({ game, busy, onSave, onCancel }) {
  const [title, setTitle] = useState(game.title);
  const [budget, setBudget] = useState(game.budget ?? "");
  const [stealLimit, setStealLimit] = useState(game.stealLimit);
  const [finalExchange, setFinalExchange] = useState(game.finalExchange);
  const [selected, setSelected] = useState(() => game.phase === "none" ? game.eligible.map(member => member.accountId) : game.players.filter(player => game.eligible.some(member => member.accountId === player.accountId)).map(player => player.accountId));
  const [guests, setGuests] = useState(() => game.players.filter(player => !game.eligible.some(member => member.accountId === player.accountId)).map(player => player.name));
  const [guestName, setGuestName] = useState("");
  const activeSelected = selected.filter(id => game.eligible.some(member => member.accountId === id));
  function addGuest() {
    const name = guestName.trim();
    if (!name) return;
    setGuests(current => [...current, name]); setGuestName("");
  }
  function save(event) {
    event.preventDefault();
    const extra = guestName.trim();
    onSave({ title, budget: budget === "" ? null : Number(budget), stealLimit, finalExchange,
      players: [...activeSelected.map(accountId => ({ accountId })), ...guests.map(name => ({ name })), ...(extra ? [{ name: extra }] : [])] });
  }
  return <form className="elephant-setup form-stack" onSubmit={save}>
    <Field label="Game title"><input maxLength={60} required value={title} onChange={event => setTitle(event.target.value)}/></Field>
    <div className="form-row">
      <Field label="Gift budget (optional)"><input type="number" inputMode="decimal" min="0" max="1000000" step="0.01" value={budget} placeholder="25" onChange={event => setBudget(event.target.value)}/></Field>
      <Field label="Maximum steals per gift"><select value={stealLimit} onChange={event => setStealLimit(Number(event.target.value))}>{Array.from({length: 10}, (_, i) => i + 1).map(limit => <option key={limit} value={limit}>{limit} {limit === 1 ? "steal" : "steals"}{limit === 2 ? " (default)" : ""}</option>)}</select></Field>
    </div>
    <label className="elephant-checkbox elephant-rule-option"><input type="checkbox" checked={finalExchange} onChange={event => setFinalExchange(event.target.checked)}/><span><strong>Final exchange for player #1</strong><small>Once every gift is opened, player #1 may trade their gift for another unlocked gift if their own is also unlocked.</small></span></label>
    <fieldset className="elephant-roster-editor">
      <legend>Who's playing? <span>{activeSelected.length + guests.length} selected</span></legend>
      <p className="field-hint">Choose the group members who brought a gift. Add guests by name if they don't have a wishlist. Game names and results are visible to anyone with the group link.</p>
      <div className="elephant-member-picker">{game.eligible.map(member => <label className="elephant-checkbox" key={member.accountId}><input type="checkbox" checked={activeSelected.includes(member.accountId)} onChange={event => setSelected(current => event.target.checked ? [...current, member.accountId] : current.filter(id => id !== member.accountId))}/><span>{member.name}</span></label>)}</div>
      <div className="elephant-guest-input"><Field label="Add a guest"><input maxLength={80} placeholder="Name or nickname" value={guestName} onChange={event => setGuestName(event.target.value)} onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); addGuest(); } }}/></Field><Button type="button" variant="secondary" disabled={!guestName.trim()} onClick={addGuest}><Plus size={16}/> Add guest</Button></div>
      {guests.length > 0 && <div className="santa-exclusion-list">{guests.map((guest, index) => <button className="santa-exclusion selected" type="button" key={index} onClick={() => setGuests(current => current.filter((_, i) => i !== index))} aria-label={`Remove guest ${guest}`}>{guest} <X size={13}/></button>)}</div>}
      <p className="field-hint">The organizer records moves for guests. Group members can also take their own turn from their phone.</p>
    </fieldset>
    <div className="form-actions">{onCancel && <Button type="button" variant="secondary" onClick={onCancel}>Cancel</Button>}<Button type="submit" disabled={Boolean(busy)}>{busy ? "Saving…" : "Save game setup"}</Button></div>
  </form>;
}

function PlayerBoard({ game }) {
  const ordered = game.order.length ? game.order.map(id => game.players.find(player => player.id === id)) : game.players;
  return <section className="window-panel elephant-players">
    <WindowBar title={game.order.length ? "Draw order" : "Players"} meta={`${game.players.length} players`}/>
    <div className="elephant-player-grid">
      {ordered.map(player => {
        const gift = game.gifts.find(item => item.holderId === player.id);
        const current = player.id === game.currentPlayerId;
        return <article className={"elephant-player " + (current ? "current" : "")} key={player.id}>
          <span className="elephant-number">{player.number ? String(player.number).padStart(2, "0") : <Users size={18}/>}</span>
          <div><strong>{player.name}{player.id === game.myPlayerId && <small> (you)</small>}</strong><span>{current ? "Up now" : gift ? gift.name : game.phase === "drawn" ? "Ready to play" : game.phase === "setup" ? "Playing" : "Waiting"}</span></div>
          {gift?.steals >= game.stealLimit && <Lock size={16} aria-label="Gift locked"/>}
        </article>;
      })}
      {!ordered.length && <p className="field-hint">Add at least two players to draw numbers.</p>}
    </div>
  </section>;
}

function OpenGift({ onOpen, disabled }) {
  const [name, setName] = useState("");
  return <form className="elephant-open-form" onSubmit={event => { event.preventDefault(); onOpen(name); }}>
    <Field label="What was unwrapped?" hint="Give it a short name so everyone can track it."><input value={name} maxLength={80} placeholder="Coffee mug, candle, funny socks…" onChange={event => setName(event.target.value)}/></Field>
    <Button type="submit" disabled={disabled}><Gift size={17}/> Record opened gift</Button>
  </form>;
}

function GiftBoard({ game, disabled, confirmMove }) {
  const active = game.phase === "playing" || game.phase === "final";
  return <section className="window-panel elephant-gifts">
    <WindowBar title={game.phase === "complete" ? "Final gifts" : "Opened gifts"} meta={`${game.gifts.length} / ${game.players.length}`}/>
    {!game.gifts.length ? <div className="elephant-no-gifts"><Gift size={32}/><p>All gifts are still wrapped. Player #1 starts by opening one.</p></div> : <div className="elephant-gift-grid">{game.gifts.map(gift => {
      const holder = game.players.find(player => player.id === gift.holderId);
      const locked = gift.steals >= game.stealLimit;
      const available = game.availableGiftIds.includes(gift.id);
      return <article className={"elephant-gift " + (locked ? "locked" : "")} key={gift.id}>
        <div className="elephant-gift-heading"><span className="empty-icon"><Gift size={21}/></span><div><h3>{gift.name}</h3><p>Held by {holder?.name}</p></div></div>
        <div className="elephant-gift-count"><span>{gift.steals} / {game.stealLimit} steals</span>{locked && <span className="elephant-lock"><Lock size={13}/> Locked</span>}<span className="elephant-steal-meter" aria-hidden="true">{Array.from({ length: game.stealLimit }, (_, index) => <i key={index} className={index < gift.steals ? "used" : ""}/>)}</span></div>
        {active && game.canPlay && available && <Button variant="secondary" disabled={disabled} onClick={() => confirmMove(game.phase === "final" ? "swap" : "steal", gift)}><ArrowLeftRight size={16}/>{game.phase === "final" ? "Exchange for this" : "Steal this gift"}</Button>}
        {active && game.blockedGiftId === gift.id && !locked && <p className="field-hint">Can't steal this straight back.</p>}
      </article>;
    })}</div>}
  </section>;
}

export function WhiteElephantPage({ handle, navigate }) {
  const { game, busy, error, loadError, mutate } = useGame(handle, 5000);
  const [editing, setEditing] = useState(false);
  const [confirmation, setConfirmation] = useState(null);
  const [notice, setNotice] = useState("");

  async function perform(action, details = {}, version = game?.version) {
    setConfirmation(null); setNotice("");
    const saved = await mutate(action, details, version);
    if (saved) {
      setEditing(false);
      if (action === "remove") navigate("/g/" + encodeURIComponent(handle));
    }
  }
  function confirm(action, title, description, details = {}, danger = false) {
    setConfirmation({ action, title, description, details, danger, version: game.version });
  }
  function confirmMove(action, gift) {
    confirm("move", action === "swap" ? `Exchange for ${gift.name}?` : `Steal ${gift.name}?`, action === "swap" ? "This is the final exchange and ends the game." : "The current holder gets another turn right away.", { action, giftId: gift.id });
  }
  const current = game?.players.find(player => player.id === game.currentPlayerId);
  const me = game?.players.find(player => player.id === game.myPlayerId);
  const disabled = Boolean(busy || loadError);
  const pending = confirmation?.version === game?.version ? confirmation : null;

  return <><header className="site-header"><Brand navigate={navigate}/><Button variant="quiet" onClick={() => navigate("/g/" + encodeURIComponent(handle))}><ArrowLeft size={16}/> Back to group</Button></header>
    <main className="group-page elephant-page">
      {!game ? <p className="center-state">{loadError || "Opening your game…"}</p> : game.phase === "none" && !game.canManage ? <Empty title="No White Elephant game yet" description="Ask the group organizer to set up the gift exchange." action={<Button onClick={() => navigate("/g/" + encodeURIComponent(handle))}>Back to group</Button>}/> : <>
        <header className="group-page-heading elephant-heading"><div><p>{game.groupName}</p><h1>{game.title}</h1><div className="elephant-heading-meta"><span>{game.budget === null ? "Gift exchange" : `${money(game.budget)} gift budget`}</span><span>{game.stealLimit} {game.stealLimit === 1 ? "steal" : "steals"} per gift</span>{game.phase !== "none" && <span>{phaseLabels[game.phase]}</span>}</div></div><div className="elephant-heading-actions"><Button variant="secondary" onClick={async () => setNotice(await copyText(new URL(gamePath(handle), location.origin).href) ? "Game link copied." : new URL(gamePath(handle), location.origin).href)}><Link2 size={16}/> Copy game link</Button>{document.fullscreenEnabled && <Button variant="quiet" onClick={() => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen().catch(() => {})}><Maximize size={16}/> Full screen</Button>}</div></header>
        <Message>{notice}</Message><Message error>{error || loadError}</Message>
        {game.phase === "none" || (game.phase === "setup" && editing) ? <section className="window-panel"><WindowBar title="Game setup"/><GameSetup key={game.version || "new"} game={game} busy={busy} onSave={details => perform("save", details)} onCancel={game.phase === "setup" ? () => setEditing(false) : null}/></section> : <>
          {game.phase === "setup" ? <section className="santa-card elephant-turn"><div className="elephant-turn-copy"><span className="elephant-label">Before the game</span><h2>{game.players.length} players ready</h2><p>{game.canManage ? "Make sure each person has brought a wrapped gift. Then draw the playing order." : "The organizer will draw numbers when everyone is ready."}</p></div>{game.canManage && <div className="santa-actions"><Button variant="secondary" disabled={disabled} onClick={() => setEditing(true)}>Edit setup</Button><Button disabled={disabled || game.players.length < 2} onClick={() => confirm("draw", "Draw everyone's numbers?", "The numbers will be randomly assigned and shared on the game board.")}><Shuffle size={17}/> Draw numbers</Button><Button variant="quiet" disabled={disabled} onClick={() => confirm("remove", "Remove this game?", "This removes the saved game setup from the group.", {}, true)}>Remove game</Button></div>}</section> : game.phase === "drawn" ? <section className="santa-card elephant-turn"><div className="elephant-turn-copy"><span className="elephant-label">Numbers drawn</span><h2>{me ? `Your number is ${me.number}.` : "Your playing order is ready."}</h2><p>Player #1 goes first. Everyone can follow the order below.</p></div>{game.canManage && <div><Button disabled={disabled} onClick={() => perform("start")}><Gift size={17}/> Start playing</Button></div>}</section> : game.phase === "complete" ? <section className="santa-card elephant-turn"><div className="elephant-turn-copy"><span className="elephant-label"><Check size={17}/> Game complete</span><h2>Everyone has a gift!</h2><p>{game.lastMove} The final gift holders are shown below.</p></div></section> : <section className="santa-card elephant-turn live" aria-live="polite">
            <div className="elephant-turn-top"><span className="elephant-current-number">{String(current?.number || 0).padStart(2, "0")}</span><div className="elephant-turn-copy"><span className="elephant-label">{game.phase === "final" ? "Final exchange" : game.blockedGiftId ? "Stolen gift · another turn" : `Turn ${game.turnIndex + 1} of ${game.players.length}`}</span><h2>{current?.name || "Next player"}{current?.id === me?.id && <small>(you)</small>}</h2><p>{game.phase === "final" ? "Keep your gift or exchange it for an unlocked gift below." : game.blockedGiftId ? "Open a wrapped gift or steal another unlocked gift." : game.gifts.length ? "Open a wrapped gift or steal an eligible gift." : "Open the first wrapped gift."}</p></div><div className="elephant-remaining"><strong>{game.remaining}</strong><span>wrapped <br/>remaining</span></div></div>
            {game.lastMove && <p className="elephant-last-move">{game.lastMove}</p>}
            {game.canPlay && (game.phase === "playing" ? <OpenGift key={game.version} disabled={disabled || game.remaining < 1} onOpen={name => perform("move", { action: "open", name })}/> : <div><Button disabled={disabled} onClick={() => confirm("move", "Keep this gift?", "This ends the game with everyone's current gifts.", { action: "keep" })}><Check size={16}/> Keep my gift & finish</Button></div>)}
            {!game.canPlay && <p className="field-hint">{me ? `Your number is ${me.number}. Follow the current turn.` : "The organizer or the current player records each move."}</p>}
          </section>}
          {pending && <div className="modal-backdrop"><section className="modal" role="dialog" aria-modal="true" aria-labelledby="elephant-confirm-title"><h2 id="elephant-confirm-title">{pending.title}</h2><p>{pending.description}</p><div className="form-actions"><Button variant="secondary" autoFocus onClick={() => setConfirmation(null)}>Cancel</Button><Button variant={pending.danger ? "danger" : "primary"} disabled={disabled} onClick={() => perform(pending.action, pending.details, pending.version)}>Confirm</Button></div></section></div>}
          <PlayerBoard game={game}/>
          {["playing", "final", "complete"].includes(game.phase) && <GiftBoard game={game} disabled={disabled} confirmMove={confirmMove}/>}
          {game.canManage && game.phase !== "setup" && <div className="elephant-controls">{game.canUndo && <Button variant="secondary" disabled={disabled} onClick={() => confirm("undo", "Undo the last move?", "The previous turn and gift holders will be restored.")}><RotateCcw size={16}/> Undo last move</Button>}<Button variant="danger" disabled={disabled} onClick={() => confirm("reset", "Reset the game?", "Drawn numbers, gift assignments and steals will be cleared. Your rules and players stay saved.", {}, true)}><RotateCcw size={16}/> Reset game</Button></div>}
        </>}
        <GameRules game={game}/>
      </>}
    </main></>;
}
