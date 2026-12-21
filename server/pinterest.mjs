import { randomBytes } from "node:crypto";
import { HttpError, object } from "./validation.mjs";
import sharp from "sharp";

const API = "https://api.pinterest.com/v5";
const validId = value => typeof value === "string" && /^\d{1,24}$/.test(value);
const validColor = value => typeof value === "string" && /^#[a-f\d]{6}$/i.test(value);
function imageUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname === "i.pinimg.com" && !url.port && !url.username && !url.password ? url.href : "";
  } catch { return ""; }
}
function clean(value, max) { return typeof value === "string" ? value.trim().slice(0, max) : ""; }

export function pinterestImportApproved(config = {}) {
  return config.importApproved ?? (process.env.PINTEREST_IMPORT_APPROVED === "true");
}

export function normalizePin(raw) {
  if (!validId(raw?.id)) return null;
  const images = raw.media?.images || {};
  const candidates = [images["600x"]?.url, images["400x300"]?.url, images["150x150"]?.url, images["1200x"]?.url, raw.media?.cover_image_url];
  return {
    id: raw.id,
    title: clean(raw.title, 120) || clean(raw.alt_text, 120) || "Pinterest inspiration",
    description: clean(raw.description, 300),
    altText: clean(raw.alt_text, 300),
    image: candidates.map(imageUrl).find(Boolean) || "",
    color: validColor(raw.dominant_color) ? raw.dominant_color.toLowerCase() : "",
    product: raw.is_product === true,
  };
}

// Only sample thumbnail URLs returned by the API during the current connection.
// The bytes and sampled colors stay in memory, with strict size and time limits.
async function sampleImageColor(value, fetchImage) {
  const maxBytes = 2 * 1024 * 1024;
  try {
    let url = imageUrl(value);
    let response;
    for (let redirects = 0; redirects <= 2 && url; redirects++) {
      response = await fetchImage(url, { redirect: "manual", signal: AbortSignal.timeout(5000), headers: { Accept: "image/*" } });
      if (response.status < 300 || response.status >= 400) break;
      const destination = response.headers.get("location");
      await response.body?.cancel();
      url = destination ? imageUrl(new URL(destination, url).href) : "";
    }
    if (!response?.ok || !response.body || !response.headers.get("content-type")?.startsWith("image/") || Number(response.headers.get("content-length")) > maxBytes) {
      await response?.body?.cancel();
      return "";
    }
    const reader = response.body.getReader();
    const chunks = [];
    let size = 0;
    while (true) {
      const { done, value: chunk } = await reader.read();
      if (done) break;
      size += chunk.byteLength;
      if (size > maxBytes) { await reader.cancel(); return ""; }
      chunks.push(Buffer.from(chunk));
    }
    const { data, info } = await sharp(Buffer.concat(chunks), { limitInputPixels: 16000000 })
      .resize(32, 32, { fit: "inside", withoutEnlargement: true }).flatten({ background: "#ffffff" })
      .toColourspace("srgb").raw().toBuffer({ resolveWithObject: true });
    if (info.channels !== 3) return "";
    const buckets = new Map();
    for (let offset = 0; offset < data.length; offset += 3) {
      const r = data[offset], g = data[offset + 1], b = data[offset + 2];
      const key = `${r >> 5}:${g >> 5}:${b >> 5}`;
      const bucket = buckets.get(key) || { count: 0, r: 0, g: 0, b: 0 };
      bucket.count++; bucket.r += r; bucket.g += g; bucket.b += b;
      buckets.set(key, bucket);
    }
    const dominant = [...buckets.values()].sort((a, b) => b.count - a.count)[0];
    return dominant ? "#" + [dominant.r, dominant.g, dominant.b].map(channel => Math.round(channel / dominant.count).toString(16).padStart(2, "0")).join("") : "";
  } catch { return ""; }
}

export function registerPinterest(app, { requireOwner, origin, limiter, config = {}, fetcher = fetch }) {
  const clientId = config.clientId ?? process.env.PINTEREST_CLIENT_ID;
  const clientSecret = config.clientSecret ?? process.env.PINTEREST_CLIENT_SECRET;
  const enabled = Boolean(clientId && clientSecret);
  const importEnabled = enabled && pinterestImportApproved(config);
  const callback = new URL("/api/pinterest/callback", origin).href;
  const expectedScopes = "boards:read,pins:read";
  const fetchImage = config.imageFetcher || fetch;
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
  function safeCode(value) {
    if (typeof value !== "string" && typeof value !== "number") return "";
    const code = String(value);
    return /^[a-z0-9_]{1,60}$/i.test(code) ? code : "";
  }

  async function pinterestRequest(req, path, current) {
    let response;
    // Retrying a read once helps if a temporary network or Pinterest error
    // interrupts the first board request after login.
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        response = await fetcher(API + path, { headers: { Authorization: "Bearer " + current.access, Accept: "application/json" }, redirect: "error", signal: AbortSignal.timeout(10000) });
        if (response.status < 500 || attempt === 1) break;
        await response.body?.cancel();
      } catch (error) {
        if (attempt === 0) continue;
        const code = safeCode(error.cause?.code || error.code || error.name);
        console.warn("Pinterest API connection failed", code || "network error");
        throw new HttpError(502, `Wishlist.exe could not reach Pinterest${code ? ` (${code})` : ""}. Retry loading your boards.`);
      }
    }
    const result = await response.json().catch(() => null);
    if (response.status === 401) {
      connections.delete(session(req));
      throw new HttpError(401, "Your Pinterest connection expired. Connect again to browse your boards.");
    }
    if (!response.ok) {
      const code = safeCode(result?.code);
      const detail = `HTTP ${response.status}${code ? `, Pinterest code ${code}` : ""}`;
      console.warn("Pinterest API rejected a read request", detail);
      if (response.status === 403) throw new HttpError(403, `Pinterest denied board or Pin access (${detail}). Check your app permissions or choose another public board.`);
      if (response.status === 429) throw new HttpError(429, `Pinterest's API request limit was reached (${detail}). Try again later.`);
      throw new HttpError(502, `Pinterest could not load your boards or Pins (${detail}). Retry loading them.`);
    }
    if (!result || typeof result !== "object" || Array.isArray(result)) {
      console.warn("Pinterest API returned an unexpected response", response.status);
      throw new HttpError(502, "Pinterest returned an unexpected response. Retry loading your boards.");
    }
    return result;
  }

  function pinResults(result) {
    if (result.items == null) return [];
    if (!Array.isArray(result.items)) throw new HttpError(502, "Pinterest returned an unexpected board or Pin list. Retry loading it.");
    return result.items.filter(Boolean);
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
    if (!enabled || !req.owner || !pending || pending.session !== session(req)) return redirect(res, "session-expired");
    if (req.query.error === "access_denied") return redirect(res, "cancelled");
    if (typeof req.query.code !== "string") return redirect(res, "authorization-error");
    try {
      const response = await fetcher(API + "/oauth/token", {
        method: "POST",
        headers: { Authorization: "Basic " + Buffer.from(clientId + ":" + clientSecret).toString("base64"), "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ grant_type: "authorization_code", code: req.query.code, redirect_uri: callback }),
        redirect: "error", signal: AbortSignal.timeout(10000),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || typeof result?.access_token !== "string") {
        const code = safeCode(result?.code || result?.error);
        console.warn("Pinterest OAuth token exchange failed", response.status, code || "");
        return redirect(res, response.status === 401 || result?.error === "invalid_client" ? "credentials-error" : "token-error");
      }
      if (typeof result.scope === "string" && expectedScopes.split(",").some(scope => !result.scope.split(/[\s,]+/).includes(scope))) {
        return redirect(res, "scope-error");
      }
      // Use a short-lived connection for this browsing session. No refresh
      // token or Pinterest password is stored on the NAS.
      const seconds = Number(result.expires_in);
      const duration = Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, 3600) : 3600;
      connections.set(session(req), { access: result.access_token, expires: Date.now() + duration * 1000, pins: new Map() });
      redirect(res, "connected");
    } catch (error) {
      console.warn("Pinterest OAuth connection failed", safeCode(error.cause?.code || error.code || error.name));
      redirect(res, "network-error");
    }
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
    const result = await pinterestRequest(req, "/boards?" + params, current);
    const boards = pinResults(result).filter(board => validId(board.id) && board.privacy === "PUBLIC")
      .map(board => ({ id: board.id, name: clean(board.name, 100), image: imageUrl(board.media?.image_cover_url) }));
    res.json({ boards, bookmark: typeof result.bookmark === "string" ? result.bookmark : null });
  });

  app.get("/api/pinterest/boards/:id/pins", requireOwner, limit, async (req, res) => {
    const current = requireConnection(req);
    if (!validId(req.params.id)) throw new HttpError(400, "Choose a valid board.");
    const board = await pinterestRequest(req, "/boards/" + req.params.id, current);
    if (board.privacy !== "PUBLIC") throw new HttpError(403, "Choose a public Pinterest board to share pins.");
    const result = await pinterestRequest(req, "/boards/" + req.params.id + "/pins?" + pagination(req), current);
    const pins = pinResults(result).map(normalizePin).filter(Boolean);
    for (const pin of pins) {
      const existing = current.pins.get(pin.id);
      if (existing?.color && !pin.color) pin.color = existing.color;
      current.pins.delete(pin.id);
      current.pins.set(pin.id, { image: pin.image, color: pin.color });
    }
    while (current.pins.size > 2000) current.pins.delete(current.pins.keys().next().value);
    res.json({ pins, bookmark: typeof result.bookmark === "string" ? result.bookmark : null });
  });
  app.post("/api/pinterest/palette", requireOwner, limit, async (req, res) => {
    const current = requireConnection(req);
    const { ids } = object(req.body);
    if (!Array.isArray(ids) || ids.length < 1 || ids.length > 6 || ids.some(id => !validId(id) || !current.pins.has(id))) {
      throw new HttpError(400, "Select up to six Pins from your connected boards.");
    }
    const colors = await Promise.all([...new Set(ids)].map(async id => {
      const pin = current.pins.get(id);
      if (!pin.color && pin.image) pin.color = await sampleImageColor(pin.image, fetchImage);
      return { id, color: pin.color };
    }));
    res.json({ colors });
  });
  return req => connections.delete(session(req));
}
