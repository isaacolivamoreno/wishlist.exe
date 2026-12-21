import { randomBytes } from "node:crypto";
import { HttpError } from "./validation.mjs";

const API = "https://api.pinterest.com/v5";
const validId = value => typeof value === "string" && /^\d{1,24}$/.test(value);
const validColor = value => typeof value === "string" && /^#[a-f\d]{6}$/i.test(value);
function imageUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname === "i.pinimg.com" && !url.username && !url.password ? url.href : "";
  } catch { return ""; }
}
function clean(value, max) { return typeof value === "string" ? value.trim().slice(0, max) : ""; }

export function pinterestImportApproved(config = {}) {
  return config.importApproved ?? (process.env.PINTEREST_IMPORT_APPROVED === "true");
}

export function normalizePin(raw) {
  if (!validId(raw?.id)) return null;
  const images = raw.media?.images || {};
  const candidates = [images["600x"]?.url, images["400x300"]?.url, images["150x150"]?.url, raw.media?.cover_image_url];
  return {
    id: raw.id,
    title: clean(raw.title, 120) || clean(raw.alt_text, 120) || "Pinterest inspiration",
    description: clean(raw.description, 300),
    image: candidates.map(imageUrl).find(Boolean) || "",
    color: validColor(raw.dominant_color) ? raw.dominant_color.toLowerCase() : "",
    product: raw.is_product === true,
  };
}

export function registerPinterest(app, { requireOwner, origin, limiter, config = {}, fetcher = fetch }) {
  const clientId = config.clientId ?? process.env.PINTEREST_CLIENT_ID;
  const clientSecret = config.clientSecret ?? process.env.PINTEREST_CLIENT_SECRET;
  const enabled = Boolean(clientId && clientSecret);
  const importEnabled = enabled && pinterestImportApproved(config);
  const callback = new URL("/api/pinterest/callback", origin).href;
  const expectedScopes = "boards:read,pins:read";
  const states = new Map();
  const connections = new Map();
  const limit = limiter(60000, 25, "Wait a moment before loading more Pinterest pins.");
  const session = req => req.cookies.wishlist_owner;
  function cleanup() {
    const now = Date.now();
    for (const [key, value] of states) if (value.expires < now) states.delete(key);
    for (const [key, value] of connections) if (value.expires < now) connections.delete(key);
  }
  function connection(req) {
    cleanup();
    return connections.get(session(req));
  }
  function requireConnection(req) {
    if (!enabled) throw new HttpError(503, "Pinterest Beta is not configured yet.");
    const value = connection(req);
    if (!value) throw new HttpError(401, "Connect Pinterest to browse your boards.");
    return value;
  }
  async function pinterestRequest(path, access) {
    const response = await fetcher(API + path, { headers: { Authorization: "Bearer " + access, Accept: "application/json" }, redirect: "error", signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new HttpError(response.status === 429 ? 429 : 502, "Pinterest could not load your pins. Reconnect or try again later.");
    return response.json();
  }
  function pagination(req) {
    const params = new URLSearchParams({ page_size: "30" });
    if (typeof req.query.bookmark === "string" && req.query.bookmark.length <= 2000) params.set("bookmark", req.query.bookmark);
    return params;
  }
  const redirect = (res, result) => res.redirect(303, "/studio?pinterest=" + result);

  app.get("/api/pinterest/status", requireOwner, (_req, res) => {
    res.json({ enabled, importEnabled, connected: Boolean(connection(_req)) });
  });

  app.post("/api/pinterest/connect", requireOwner, limit, (req, res) => {
    if (!enabled) throw new HttpError(503, "Pinterest Beta needs an approved developer app.");
    cleanup();
    const state = randomBytes(32).toString("base64url");
    states.set(state, { session: session(req), expires: Date.now() + 10 * 60000 });
    const params = new URLSearchParams({ client_id: clientId, redirect_uri: callback, response_type: "code", scope: expectedScopes, state });
    res.json({ url: "https://www.pinterest.com/oauth/?" + params });
  });

  app.get("/api/pinterest/callback", async (req, res) => {
    cleanup();
    const state = typeof req.query.state === "string" ? req.query.state : "";
    const pending = states.get(state);
    states.delete(state);
    if (!enabled || !req.owner || !pending || pending.session !== session(req) || typeof req.query.code !== "string") return redirect(res, "error");
    try {
      const response = await fetcher(API + "/oauth/token", {
        method: "POST",
        headers: { Authorization: "Basic " + Buffer.from(clientId + ":" + clientSecret).toString("base64"), "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ grant_type: "authorization_code", code: req.query.code, redirect_uri: callback }),
        redirect: "error", signal: AbortSignal.timeout(10000),
      });
      const result = await response.json();
      if (!response.ok || typeof result.access_token !== "string") return redirect(res, "error");
      // Use a short-lived connection for this browsing session. No refresh
      // token or Pinterest password is stored on the NAS.
      const seconds = Number(result.expires_in);
      const duration = Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, 3600) : 3600;
      connections.set(session(req), { access: result.access_token, expires: Date.now() + duration * 1000 });
      redirect(res, "connected");
    } catch { redirect(res, "error"); }
  });

  app.post("/api/pinterest/disconnect", requireOwner, (req, res) => {
    connections.delete(session(req));
    for (const [key, value] of states) if (value.session === session(req)) states.delete(key);
    res.json({ ok: true });
  });

  app.get("/api/pinterest/boards", requireOwner, limit, async (req, res) => {
    const current = requireConnection(req);
    const params = pagination(req);
    params.set("privacy", "PUBLIC");
    const result = await pinterestRequest("/boards?" + params, current.access);
    const boards = (result.items || []).filter(board => validId(board.id) && board.privacy === "PUBLIC")
      .map(board => ({ id: board.id, name: clean(board.name, 100), image: imageUrl(board.media?.image_cover_url) }));
    res.json({ boards, bookmark: typeof result.bookmark === "string" ? result.bookmark : null });
  });

  app.get("/api/pinterest/boards/:id/pins", requireOwner, limit, async (req, res) => {
    const current = requireConnection(req);
    if (!validId(req.params.id)) throw new HttpError(400, "Choose a valid board.");
    const board = await pinterestRequest("/boards/" + req.params.id, current.access);
    if (board.privacy !== "PUBLIC") throw new HttpError(403, "Choose a public Pinterest board to share pins.");
    const result = await pinterestRequest("/boards/" + req.params.id + "/pins?" + pagination(req), current.access);
    res.json({ pins: (result.items || []).map(normalizePin).filter(Boolean), bookmark: typeof result.bookmark === "string" ? result.bookmark : null });
  });
  return req => connections.delete(session(req));
}
