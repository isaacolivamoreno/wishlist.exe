import React, { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Check, EyeOff, Gift, Link2, Plus, Search, Users } from "lucide-react";
import { api, copyText } from "./api.js";
import { Brand, Button, Empty, Field, Initials, Message } from "./ui.jsx";
import { minimumPasswordLength } from "../shared/model.js";
import { SecretSanta } from "./SecretSanta.jsx";
import { WhiteElephantCard } from "./WhiteElephant.jsx";

export function groupHandle(value) {
  return value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0,40).replace(/-+$/,"");
}
export const groupUrl = handle => new URL("/g/" + handle, location.origin).href;
export function rememberSurprise(slug) {
  try { localStorage.setItem("wishlist-surprise-" + slug, "1"); } catch {}
}

export function GroupFinder({ navigate, compact = false }) {
  const [name, setName] = useState("");
  function submit(event) {
    event.preventDefault();
    const handle = groupHandle(name);
    if (handle) navigate("/g/" + handle);
  }
  return <section className={"group-finder " + (compact?"compact":"")}><div><span className="empty-icon"><Users size={24}/></span><h2>Find your people.</h2><p>One shared link for everyone's wishlist. Create a group for your family or friends, or look up a group by name.</p></div><div className="group-finder-actions"><form onSubmit={submit}><label className="group-search"><Search size={18}/><input required value={name} onChange={event=>setName(event.target.value)} placeholder="Group name" aria-label="Group name"/></label><Button type="submit">Find group <ArrowRight size={16}/></Button></form><Button variant="secondary" onClick={()=>navigate("/groups/new")}><Plus size={17}/> Create a group</Button></div></section>;
}

function NameFields({ first, last, setFirst, setLast }) {
  return <div className="form-row"><Field label="First name"><input required maxLength={40} autoComplete="given-name" value={first} onChange={event=>setFirst(event.target.value)} placeholder="Irene"/></Field><Field label="Last name"><input required maxLength={50} autoComplete="family-name" value={last} onChange={event=>setLast(event.target.value)} placeholder="Johnson"/></Field></div>;
}

export function CreateGroup({ navigate, onGroupCreated }) {
  const [name,setName]=useState("");
  const [first,setFirst]=useState("");
  const [last,setLast]=useState("");
  const [draft,setDraft]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  useEffect(()=>{api("/me").then(({list})=>{setDraft(Boolean(list.draft));const words=list.profile.displayName.trim().split(/\s+/);setFirst(words[0]||"");setLast(words.slice(1).join(" "));}).catch(()=>{});},[]);
  async function submit(event){
    event.preventDefault();setBusy(true);setError("");
    try{const result=await api("/groups",{method:"POST",body:{name,firstName:first,lastName:last}});onGroupCreated({...result,newGroup:true});}
    catch(err){setError(err.message);}
    finally{setBusy(false);}
  }
  if (draft) return <div className="auth-page"><header className="site-header"><Brand navigate={navigate}/></header><main className="group-create"><Empty title="Save your personal wishlist first" description="Create an account from your draft before linking it to a group." action={<Button onClick={()=>navigate("/studio")}>Return to my wishlist <ArrowRight size={16}/></Button>}/></main></div>;
  return <div className="auth-page"><header className="site-header"><Brand navigate={navigate}/><Button variant="quiet" onClick={()=>navigate("/")}><ArrowLeft size={16}/> Home</Button></header><main className="group-create"><section className="auth-card standalone"><span className="empty-icon"><Users size={27}/></span><h1>Create your group.</h1><p>Share one group link with family or friends. Everyone can add their own wishlist, without creating an account first.</p><form onSubmit={submit}><Field label="Unique group name" hint={"Link: /g/" + (groupHandle(name)||"your-group")}><input required maxLength={60} value={name} onChange={event=>setName(event.target.value)} placeholder="Johnson family"/></Field><NameFields first={first} last={last} setFirst={setFirst} setLast={setLast}/><p className="field-hint">Your name will appear in the group so people can find your wishlist.</p><Message error>{error}</Message><Button type="submit" disabled={busy} className="full-width">{busy?"Creating…":"Create group"} <ArrowRight size={18}/></Button></form></section></main></div>;
}

export function GroupPage({handle,navigate,onGroupCreated}){
  const [group,setGroup]=useState(null);
  const [error,setError]=useState("");
  const [message,setMessage]=useState("");
  const [find,setFind]=useState("");
  const [join,setJoin]=useState(false);
  const [first,setFirst]=useState("");
  const [last,setLast]=useState("");
  const [busy,setBusy]=useState(false);
  useEffect(()=>{let active=true; api("/groups/"+encodeURIComponent(handle)).then(({group})=>{if(active){setGroup(group);const me=group.members.find(member=>member.isMe);if(me){rememberSurprise(me.slug);setFirst(me.firstName);setLast(me.lastName);}}}).catch(err=>active&&setError(err.message));return()=>{active=false;};},[handle]);
  async function joinGroup(event){
    event.preventDefault();setBusy(true);setError("");
    try {const result=await api("/groups/"+encodeURIComponent(handle)+"/join",{method:"POST",body:{firstName:first,lastName:last}});rememberSurprise(result.list.slug);onGroupCreated(result);}
    catch(err){setError(err.message);}
    finally{setBusy(false);}
  }
  function own(member){rememberSurprise(member.slug);navigate("/w/"+member.slug+"?surprise=1");}
  const members=group?.members||[];
  const match=members.filter(member=>(member.firstName+" "+member.lastName).toLowerCase().includes(find.trim().toLowerCase()));
  function identify(event){
    event.preventDefault();
    const exact=members.find(member=>(member.firstName+" "+member.lastName).toLowerCase()===find.trim().toLowerCase());
    const person=exact||(find.trim()&&match.length===1?match[0]:null);
    if(person) own(person);else setMessage("Choose your name from the matching wishlists below.");
  }
  return <><header className="site-header"><Brand navigate={navigate}/><Button variant="quiet" onClick={()=>navigate("/studio")}>My wishlist <ArrowRight size={15}/></Button></header>{!group?<div className="center-state">{error?<><Empty title="Group not found" description={error}/><Button onClick={()=>navigate("/")}>Find another group</Button></>:<p>Opening your group…</p>}</div>:<main className="group-page"><header className="group-page-heading"><div><span className="empty-icon"><Users size={28}/></span><h1>{group.name}</h1><p>{members.length} {members.length===1?"wishlist":"wishlists"} · Open a gift list or find yourself below.</p></div><Button variant="secondary" onClick={async()=>setMessage(await copyText(groupUrl(group.handle))?"Group link copied. Share it in your group chat.":groupUrl(group.handle))}><Link2 size={17}/> Copy group link</Button></header><Message>{message}</Message><SecretSanta key={handle} handle={handle} navigate={navigate} /><WhiteElephantCard key={"elephant-" + handle} handle={handle} navigate={navigate}/><div className="group-quick"><div><h3>Find yourself</h3><p>Open your own wishlist with all claims hidden.</p></div><form onSubmit={identify}><input aria-label="Your first and last name" value={find} onChange={event=>setFind(event.target.value)} placeholder="First and last name"/><Button type="submit" disabled={!find.trim()}><EyeOff size={17}/> My list</Button></form></div><section className="group-members"><div className="section-intro"><div><h2>Everyone's wishlists</h2><p>Choose a person to see their gift ideas.</p></div>{group.isMember?<Button onClick={()=>navigate("/studio")}>Edit my wishlist <ArrowRight size={16}/></Button>:group.draft?<Button onClick={()=>navigate("/studio")}>Save my wishlist first <ArrowRight size={16}/></Button>:<Button onClick={()=>setJoin(!join)}><Plus size={18}/> Add my wishlist</Button>}</div>
    {join&&<div className="group-join"><h3>Add your name</h3><p>{group.signedIn?"Your current wishlist will be linked to this group.":"Create a wishlist for this group without a password. You can edit it on this device."}</p><form onSubmit={joinGroup}><NameFields first={first} last={last} setFirst={setFirst} setLast={setLast}/><Message error>{error}</Message><div className="form-actions"><Button variant="secondary" type="button" onClick={()=>setJoin(false)}>Cancel</Button><Button type="submit" disabled={busy}>{busy?"Adding…":"Add my wishlist"} <ArrowRight size={16}/></Button></div></form>{!group.signedIn&&<button className="subtle-link" onClick={()=>{sessionStorage.setItem("wishlist-join-group",group.handle);navigate("/login");}}>Already have a reusable wishlist? Sign in</button>}</div>}
    {match.length===0?<Empty title={members.length?"No matching names":"Be the first to add a wishlist"} description="Share the group link so everyone can join."/>:<div className="member-grid">{match.map(member=><article className="member-card" key={member.slug}><Initials name={member.firstName+" "+member.lastName}/><div><h3>{member.firstName} {member.lastName}</h3><p>{member.title}</p></div>{member.isMe?<Button onClick={()=>navigate("/studio")}><EyeOff size={16}/> My wishlist</Button>:<><Button onClick={()=>navigate("/w/"+member.slug)}>Open wishlist <ArrowRight size={16}/></Button><button className="subtle-link" onClick={()=>own(member)}>This is me</button></>}</article>)}</div>}
    </section></main>}</>;
}

export function GroupsEditor({ list,navigate,onUpgrade }) {
  const [groups,setGroups]=useState([]);
  const [error,setError]=useState("");
  const [message,setMessage]=useState("");
  const [confirm,setConfirm]=useState(null);
  function load(){api("/me/groups").then(({groups})=>setGroups(groups)).catch(err=>setError(err.message));}
  useEffect(load,[]);
  async function remove(group){
    try{await api("/me/groups/"+group.handle+(group.isOwner?"":"/membership"),{method:"DELETE"});setConfirm(null);load();setMessage(group.isOwner?"Group removed.":"You left the group.");}
    catch(err){setError(err.message);}
  }
  if (list.draft) return <div className="settings-card"><h3>Share with family and friends</h3><p>Save your personal wishlist to create an account, then add it to any group.</p><Button onClick={onUpgrade}>Save my wishlist <ArrowRight size={16}/></Button></div>;
  return <section><div className="panel-heading"><div><h1>Family & friends</h1><p>Share one group link so everyone can access each other's wishlists.</p></div><Button onClick={()=>list.guest&&groups.length?onUpgrade():navigate("/groups/new")}><Plus size={17}/> Create group</Button></div><Message error>{error}</Message><Message>{message}</Message>{groups.length===0?<Empty title="No groups yet" description="Create one or open a group's shared link." action={<Button onClick={()=>navigate("/groups/new")}>Create a group</Button>}/>:<div className="studio-group-list">{groups.map(group=><article className="settings-card" key={group.handle}><h3>{group.name}</h3><p>{group.members.length} published wishlists</p><div className="group-card-actions"><Button onClick={()=>navigate("/g/"+group.handle)}>Open group <ArrowRight size={16}/></Button><Button variant="secondary" onClick={async()=>setMessage(await copyText(groupUrl(group.handle))?"Group link copied.":groupUrl(group.handle))}><Link2 size={16}/> Copy group link</Button>{confirm===group.handle?<><Button variant="danger" onClick={()=>remove(group)}>Confirm {group.isOwner?"delete":"leave"}</Button><Button variant="quiet" onClick={()=>setConfirm(null)}>Cancel</Button></>:<Button variant="quiet" onClick={()=>setConfirm(group.handle)}>{group.isOwner?"Delete group":"Leave group"}</Button>}</div></article>)}</div>}{list.guest&&<div className="settings-card"><h3>Keep this wishlist for more groups</h3><p>Save it with a username and password when you want a standalone link or to use the same list elsewhere.</p><Button onClick={onUpgrade}>Save as an account <ArrowRight size={16}/></Button></div>}</section>;
}

export function UpgradeDialog({ list, close, onSuccess }) {
  const [slug,setSlug]=useState(groupHandle(list.profile.displayName).slice(0,32));
  const [password,setPassword]=useState("");
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  async function submit(event){event.preventDefault();setBusy(true);setError("");try{const result=await api("/auth/upgrade",{method:"POST",body:{slug,password}});onSuccess(result);}catch(err){setError(err.message);}finally{setBusy(false);}}
  return <div className="modal-backdrop"><section className="modal" role="dialog" aria-modal="true"><h2>{list.draft ? "Save your wishlist." : "Make this wishlist yours anywhere."}</h2><p>{list.draft ? "Create a username and password to keep everything you’ve added and get your own permanent wishlist link." : "Your existing gifts and group memberships stay with your account. Choose a username and a password."}</p><form className="form-stack" onSubmit={submit}><Field label="Unique username" hint={"Your personal link: /w/"+slug}><input required minLength={3} maxLength={32} value={slug} onChange={event=>setSlug(groupHandle(event.target.value).slice(0,32))}/></Field><Field label="Password" hint={"At least " + minimumPasswordLength + " characters."}><input required minLength={minimumPasswordLength} maxLength={128} type="password" autoComplete="new-password" value={password} onChange={event=>setPassword(event.target.value)}/></Field><Message error>{error}</Message><div className="form-actions"><Button variant="secondary" type="button" onClick={close}>{list.draft ? "Keep editing" : "Later"}</Button><Button type="submit" disabled={busy}>{busy?"Saving…":"Save my wishlist"} <ArrowRight size={16}/></Button></div></form></section></div>;
}
