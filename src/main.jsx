import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/instrument-sans/wght.css";
import "@fontsource/space-mono/400.css";
import "@fontsource/space-mono/700.css";
import "@fontsource/instrument-serif/400.css";
import "@fontsource-variable/space-grotesk";
import "./styles.css";
import Home from "./Home.jsx";
import Privacy from "./Privacy.jsx";
import Auth, { RecoveryDialog } from "./Auth.jsx";
import Studio from "./Studio.jsx";
import { PublicPage } from "./Wishlist.jsx";
import { api } from "./api.js";
import { CreateGroup, GroupFinder, GroupPage } from "./Groups.jsx";
import { Brand } from "./ui.jsx";
import { WhiteElephantPage } from "./WhiteElephant.jsx";
import { defaultTheme, themes, themeStyles } from "../shared/model.js";

function App() {
  const [path, setPath] = useState(location.pathname.replace(/\/$/, "") || "/");
  const [initialList, setInitialList] = useState(null);
  const [signedIn, setSignedIn] = useState(false);
  const [recovery, setRecovery] = useState("");
  const [preset, setPreset] = useState(() => {
    try { return themes.find(theme => theme.id === localStorage.getItem("wishlist-site-theme")) || themes[0]; }
    catch { return themes[0]; }
  });
  const siteTheme = { ...defaultTheme, id: preset.id, accent: preset.accent, secondary: preset.secondary };
  function chooseTheme(nextPreset) {
    setPreset(nextPreset);
    try { localStorage.setItem("wishlist-site-theme", nextPreset.id); } catch {}
  }
  function navigate(to) {
    history.pushState(null, "", to);
    setPath(new URL(to,location.origin).pathname.replace(/\/$/, "") || "/");
    window.scrollTo(0, 0);
  }
  useEffect(() => {
    const pop = () => setPath(location.pathname.replace(/\/$/, "") || "/");
    window.addEventListener("popstate", pop);
    return () => window.removeEventListener("popstate", pop);
  }, []);
  useEffect(() => {
    if (path !== "/") return;
    api("/me").then(() => setSignedIn(true)).catch(() => setSignedIn(false));
  }, [path]);

  function authenticated(response) {
    setInitialList(response.list);
    setSignedIn(true);
    if (response.recoveryCode) setRecovery(response.recoveryCode);
    const group = sessionStorage.getItem("wishlist-join-group");
    if(group && !response.list.draft){sessionStorage.removeItem("wishlist-join-group");navigate("/g/"+group);}else{sessionStorage.removeItem("wishlist-join-group");navigate("/studio");}
  }
  function groupCreated(result) { setInitialList(result.list);setSignedIn(true);navigate(result.newGroup?"/g/"+result.group.handle:"/studio"); }
  function loggedOut() {
    setInitialList(null);
    setSignedIn(false);
    navigate("/");
  }
  let view;
  if (path === "/studio") view = <Studio initialList={initialList} navigate={navigate} onLogout={loggedOut} onUpgradeAccount={authenticated}/>;
  else if (path === "/create" || path === "/login" || path === "/recover") view = <Auth key={path} mode={path.slice(1)} navigate={navigate} onAuthenticated={authenticated} draftTheme={siteTheme}/>;
  else if (path === "/privacy") view = <Privacy navigate={navigate}/>;
  else if (path === "/groups/new") view = <CreateGroup navigate={navigate} onGroupCreated={groupCreated}/>;
  else if (path === "/groups") view = <><header className="site-header"><Brand navigate={navigate}/></header><main className="group-page"><GroupFinder navigate={navigate}/></main></>;
  else if (/^\/g\/[^/]+\/white-elephant$/.test(path)) view = <WhiteElephantPage key={path} handle={decodeURIComponent(path.split("/")[2])} navigate={navigate}/>;
  else if (path.startsWith("/g/")) view = <GroupPage key={path} handle={decodeURIComponent(path.slice(3))} navigate={navigate} onGroupCreated={groupCreated}/>;
  else if (path === "/example") view = <PublicPage key="example" handle="example" example exampleTheme={siteTheme} navigate={navigate}/>;
  else if (path.startsWith("/w/")) view = <PublicPage key={path} handle={decodeURIComponent(path.slice(3))} navigate={navigate}/>;
  else view = <Home navigate={navigate} signedIn={signedIn} preset={preset} onThemeChange={chooseTheme}/>;
  return <div className={"site-shell theme-frame theme-" + siteTheme.id} style={themeStyles(siteTheme)}>{view}{recovery && <RecoveryDialog code={recovery} close={() => setRecovery("")}/>}</div>;
}

createRoot(document.getElementById("root")).render(<App/>);
