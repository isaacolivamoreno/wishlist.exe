import { randomBytes, randomUUID, createHash, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import express from "express";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { defaultProfile, defaultTheme, draftSessionDays, quickGiftSuggestions } from "../shared/model.js";
import { openStore, transaction } from "./store.mjs";
import { pinterestImportApproved, registerPinterest } from "./pinterest.mjs";
import { registerGroups } from "./groups.mjs";
import { registerSecretSanta } from "./secret-santa.mjs";
import { registerWhiteElephant } from "./white-elephant.mjs";
import sharp from "sharp";
import { previewProduct, readPublic } from "./product.mjs";
import { HttpError, object, text, slug, password, profile, theme, item } from "./validation.mjs";

const derive = promisify(scrypt);
const DAY = 86400000;
const OWNER_COOKIE = "wishlist_owner";
const GUEST_COOKIE = "wishlist_guest";
const token = () => randomBytes(32).toString("base64url");
const hash = value => createHash("sha256").update(value).digest("hex");
const validToken = value => typeof value === "string" && /^[\w-]{43}$/.test(value);

async function passwordHash(value, salt = randomBytes(16).toString("hex")) {
  const key = await derive(value, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 });
  return salt + ":" + key.toString("hex");
}

async function matchesPassword(value, stored) {
  if (typeof value !== "string" || value.length > 128) return false;
  const salt = stored.split(":")[0];
  if (!stored.includes(":")) return false;
  const actual = await passwordHash(value, salt);
  const a = Buffer.from(actual);
  const b = Buffer.from(stored);
  return a.length === b.length && timingSafeEqual(a, b);
}

function cookieSettings(secure, days) {
  return { httpOnly: true, sameSite: "lax", secure, path: "/", maxAge: days * DAY };
}

function itemJson(row) {
  return {
    id: row.id, name: row.name, kind: row.kind, category: row.category, price: row.price,
    budget: row.budget, description: row.description, store: row.store, note: row.note, url: row.url, image: row.image_id || "", pin: row.pin ? JSON.parse(row.pin) : null, priority: Boolean(row.priority),
  };
}

function profileJson(row) {
  return { ...defaultProfile, ...JSON.parse(row.profile) };
}

function listJson(row, items) {
  return {
    slug: row.slug, profile: profileJson(row), theme: { ...defaultTheme, ...JSON.parse(row.theme) },
    published: Boolean(row.published), onboarded: Boolean(row.onboarded), guest: Boolean(row.guest), draft: Boolean(row.draft), items,
  };
}

export function createApp({
  db = openStore(process.env.DATABASE_PATH || resolve("data/wishlist.sqlite")),
  origin = process.env.APP_ORIGIN || "http://localhost:5173",
  secure = process.env.NODE_ENV === "production",
  serveDist = true,
  limits = true,
  pinterestConfig = {},
  pinterestFetch,
} = {}) {
  if (secure && new URL(origin).protocol !== "https:") throw new Error("Set APP_ORIGIN to the public HTTPS address.");
  const app = express();
  app.locals.db = db;
  if (secure) app.set("trust proxy", 1);
  app.disable("x-powered-by");
  app.use(helmet({
    contentSecurityPolicy: { directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      fontSrc: ["'self'"],
      imgSrc: ["'self'", "data:", "blob:", "https://i.pinimg.com"],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"],
      upgradeInsecureRequests: secure ? [] : null,
    } },
    strictTransportSecurity: secure ? undefined : false,
    crossOriginEmbedderPolicy: false,
    referrerPolicy: { policy: "no-referrer" },
  }));
  app.use(cookieParser());

  // Keep mutation requests same-origin, including registration and anonymous claims.
  app.use("/api", (req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
    const supplied = req.get("origin");
    const local = !secure && supplied && /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(supplied);
    if (supplied !== origin && !local) return next(new HttpError(403, "Open the wishlist directly and try again."));
    next();
  });

  function limiter(windowMs, limit, message) {
    return limits ? rateLimit({
      windowMs, limit, standardHeaders: "draft-8", legacyHeaders: false,
      handler: (_req, _res, next) => next(new HttpError(429, message)),
    }) : (_req, _res, next) => next();
  }
  const apiLimit = limiter(60000, 180, "Too many requests. Wait a moment and try again.");
  // Players on the same party Wi-Fi refresh the shared game board together.
  const gameViewLimit = limiter(60000, 1200, "Too many game refreshes. Wait a moment and try again.");
  app.use("/api", (req, res, next) => {
    const liveGame = req.method === "GET" && /^\/groups\/[^/]+\/white-elephant$/.test(req.path);
    return (liveGame ? gameViewLimit : apiLimit)(req, res, next);
  });
  app.use("/api", express.json({ limit: "1100kb" }));

  const findAccount = db.prepare("SELECT * FROM accounts WHERE slug = ?");
  const accountById = db.prepare("SELECT * FROM accounts WHERE id = ?");
  const getItems = db.prepare("SELECT * FROM items WHERE account_id = ? ORDER BY priority DESC, created_at ASC, id ASC");
  const getImage = db.prepare("SELECT id FROM images WHERE id = ? AND account_id = ?");
  const ownerData = row => listJson(row, getItems.all(row.id).map(itemJson));
  const ownsImage = account => id => Boolean(getImage.get(id, account.id));
  const approvedPinImports = pinterestImportApproved(pinterestConfig);
  const removeExpiredDrafts = db.prepare(`
    DELETE FROM accounts WHERE draft = 1 AND NOT EXISTS (
      SELECT 1 FROM sessions WHERE account_id = accounts.id AND expires > ?
    )
  `);
  let lastDraftCleanup = 0;
  function cleanupDrafts() {
    const now = Date.now();
    if (now - lastDraftCleanup < 3600000) return;
    removeExpiredDrafts.run(now);
    lastDraftCleanup = now;
  }
  cleanupDrafts();
  function checkPinImport(pin, existingPins = []) {
    if (approvedPinImports || !pin || (!pin.image && !pin.color)) return;
    if (existingPins.some(existing => existing?.id === pin.id && existing.image === pin.image && existing.color === pin.color)) return;
    throw new HttpError(403, "Connected Pinterest imports are awaiting approval. You can add a public Pin link manually.");
  }
  function validatedProfile(row, value) {
    const validated = profile(value, ownsImage(row));
    const existingPins = profileJson(row).mood.map(photo => photo.pin);
    for (const photo of validated.mood) checkPinImport(photo.pin, existingPins);
    return validated;
  }
  function insertGift(row, gift) {
    const id = randomUUID();
    db.prepare(`
      INSERT INTO items (id, account_id, name, kind, category, price, budget, description, store, note, url, image_id, pin, priority, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, row.id, gift.name, gift.kind, gift.category, gift.price, gift.budget, gift.description, gift.store, gift.note, gift.url, gift.image || null, gift.pin ? JSON.stringify(gift.pin) : null, Number(gift.priority), Date.now());
    return id;
  }

  function startSession(row, res) {
    const secret = token();
    db.prepare("DELETE FROM sessions WHERE expires <= ?").run(Date.now());
    const days = row.draft ? draftSessionDays : row.guest ? 365 : 30;
    db.prepare("INSERT INTO sessions (token_hash, account_id, expires) VALUES (?, ?, ?)").run(hash(secret), row.id, Date.now() + days * DAY);
    res.cookie(OWNER_COOKIE, secret, cookieSettings(secure, days));
  }

  function endSession(req, res) {
    if (validToken(req.cookies[OWNER_COOKIE])) {
      db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(hash(req.cookies[OWNER_COOKIE]));
    }
    res.clearCookie(OWNER_COOKIE, { httpOnly: true, secure, sameSite: "lax", path: "/" });
  }

  app.use("/api", (req, _res, next) => {
    cleanupDrafts();
    const secret = req.cookies[OWNER_COOKIE];
    if (validToken(secret)) {
      req.owner = db.prepare(`
        SELECT accounts.* FROM sessions JOIN accounts ON accounts.id = sessions.account_id
        WHERE sessions.token_hash = ? AND sessions.expires > ?
      `).get(hash(secret), Date.now());
    }
    next();
  });

  function requireOwner(req, _res, next) {
    if (!req.owner) return next(new HttpError(401, "Sign in to manage your wishlist."));
    next();
  }

  const authLimit = limiter(10 * 60000, 15, "Too many sign-in attempts. Try again in ten minutes.");
  const signupLimit = limiter(60 * 60000, 6, "Too many new lists from this connection. Try again later.");
  const imageLimit = limiter(60000, 12, "Please wait before uploading more photos.");

  app.get("/api/health", (_req, res) => {
    db.prepare("SELECT 1").get();
    res.json({ ok: true, ...(process.env.WISHLIST_REVISION ? { revision: process.env.WISHLIST_REVISION } : {}) });
  });

  app.post("/api/auth/draft", signupLimit, (req, res) => {
    if (req.owner) return res.json({ list: ownerData(req.owner) });
    const body = object(req.body);
    const name = text(body.displayName, 60, "Your name", true);
    const draftTheme = body.theme === undefined ? defaultTheme : theme(body.theme);
    const id = randomUUID();
    const handle = "guest-" + randomBytes(12).toString("hex");
    const row = transaction(db, () => {
      db.prepare(`
        INSERT INTO accounts (id, slug, password_hash, recovery_hash, profile, theme, guest, draft, published, created_at)
        VALUES (?, ?, '', '', ?, ?, 1, 1, 0, ?)
      `).run(id, handle, JSON.stringify({ ...defaultProfile, displayName: name }), JSON.stringify(draftTheme), Date.now());
      const created = accountById.get(id);
      startSession(created, res);
      return created;
    });
    res.status(201).json({ list: ownerData(row) });
  });

  app.post("/api/auth/register", signupLimit, async (req, res) => {
    const body = object(req.body);
    const handle = slug(body.slug);
    const name = text(body.displayName, 60, "Your name", true);
    const pass = password(body.password);
    if (findAccount.get(handle)) throw new HttpError(409, "That wishlist link is taken. Try another.");
    const recoveryCode = token();
    const id = randomUUID();
    const hashed = await passwordHash(pass);
    try {
      db.prepare(`
        INSERT INTO accounts (id, slug, password_hash, recovery_hash, profile, theme, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(id, handle, hashed, hash(recoveryCode), JSON.stringify({ ...defaultProfile, displayName: name }), JSON.stringify(defaultTheme), Date.now());
    } catch (error) {
      if (String(error.message).includes("UNIQUE")) throw new HttpError(409, "That wishlist link is taken. Try another.");
      throw error;
    }
    const row = accountById.get(id);
    startSession(row, res);
    res.status(201).json({ list: ownerData(row), recoveryCode });
  });

  app.post("/api/auth/login", authLimit, async (req, res) => {
    const body = object(req.body);
    const handle = slug(body.slug);
    const row = findAccount.get(handle);
    const pass = password(body.password);
    const fallback = "00000000000000000000000000000000:" + "0".repeat(128);
    if (!(await matchesPassword(pass, row && !row.guest ? row.password_hash : fallback)) || !row || row.guest) {
      throw new HttpError(401, "The wishlist link or password is incorrect.");
    }
    endSession(req, res);
    startSession(row, res);
    res.json({ list: ownerData(row) });
  });

  app.post("/api/auth/recover", authLimit, async (req, res) => {
    const body = object(req.body);
    const row = findAccount.get(slug(body.slug));
    const recovery = text(body.recoveryCode, 100, "Recovery code", true);
    const pass = password(body.password);
    if (!row || row.guest || !validToken(recovery) || hash(recovery) !== row.recovery_hash) {
      throw new HttpError(401, "The wishlist link or recovery code is incorrect.");
    }
    const recoveryCode = token();
    const hashed = await passwordHash(pass);
    const updated = transaction(db, () => {
      const result = db.prepare("UPDATE accounts SET password_hash = ?, recovery_hash = ? WHERE id = ? AND recovery_hash = ?")
        .run(hashed, hash(recoveryCode), row.id, row.recovery_hash);
      if (!result.changes) throw new HttpError(409, "That recovery code has already been used.");
      db.prepare("DELETE FROM sessions WHERE account_id = ?").run(row.id);
      return accountById.get(row.id);
    });
    startSession(updated, res);
    res.json({ list: ownerData(updated), recoveryCode });
  });

  app.post("/api/auth/upgrade", requireOwner, authLimit, async (req, res) => {
    if (!req.owner.guest) throw new HttpError(400, "You already have a reusable wishlist account.");
    const body = object(req.body);
    const handle = slug(body.slug);
    if (findAccount.get(handle)) throw new HttpError(409, "That username is taken.");
    const pass = password(body.password);
    const recoveryCode = token();
    const hashed = await passwordHash(pass);
    let row;
    try {
      row = transaction(db, () => {
        const result = db.prepare("UPDATE accounts SET slug = ?, password_hash = ?, recovery_hash = ?, guest = 0, draft = 0 WHERE id = ? AND guest = 1")
          .run(handle, hashed, hash(recoveryCode), req.owner.id);
        if (!result.changes) throw new HttpError(409, "This account is already set up.");
        db.prepare("DELETE FROM sessions WHERE account_id = ?").run(req.owner.id);
        return accountById.get(req.owner.id);
      });
    } catch (error) {
      if (String(error.message).includes("UNIQUE")) throw new HttpError(409, "That username is taken.");
      throw error;
    }
    startSession(row, res);
    res.json({ list: ownerData(row), recoveryCode });
  });

  app.post("/api/auth/logout", (req, res) => {
    disconnectPinterest(req);
    endSession(req, res);
    res.json({ ok: true });
  });

  app.get("/api/me", requireOwner, (req, res) => res.json({ list: ownerData(req.owner) }));
  app.patch("/api/me", requireOwner, (req, res) => {
    const body = object(req.body);
    const row = req.owner;
    const nextProfile = body.profile === undefined ? row.profile : JSON.stringify(validatedProfile(row, body.profile));
    const nextTheme = body.theme === undefined ? row.theme : JSON.stringify(theme(body.theme));
    if (row.draft && body.published === true) throw new HttpError(403, "Create an account to publish and share your wishlist.");
    const published = body.published === undefined ? row.published : Number(body.published === true);
    const onboarded = body.onboarded === undefined ? row.onboarded : Number(body.onboarded === true);
    db.prepare("UPDATE accounts SET profile = ?, theme = ?, published = ?, onboarded = ? WHERE id = ?")
      .run(nextProfile, nextTheme, published, onboarded, row.id);
    res.json({ list: ownerData(accountById.get(row.id)) });
  });

  app.post("/api/me/quick-setup", requireOwner, (req, res) => {
    const row = req.owner;
    const body = object(req.body);
    const nextProfile = validatedProfile(row, body.profile);
    const nextTheme = body.theme === undefined ? row.theme : JSON.stringify(theme(body.theme));
    const suggestions = new Map(quickGiftSuggestions(nextProfile).map(gift => [gift.name, gift]));
    if (!Array.isArray(body.selectedGifts) || body.selectedGifts.length > suggestions.size ||
        body.selectedGifts.some(name => !suggestions.has(name))) {
      throw new HttpError(400, "Choose gift ideas from your suggestions.");
    }
    const existing = getItems.all(row.id);
    const existingNames = new Set(existing.map(gift => gift.name.toLocaleLowerCase()));
    const gifts = [...new Set(body.selectedGifts)]
      .filter(name => !existingNames.has(name.toLocaleLowerCase()))
      .map(name => item(suggestions.get(name), ownsImage(row)));
    if (existing.length + gifts.length > 150) throw new HttpError(400, "Your wishlist can hold up to 150 gifts.");
    transaction(db, () => {
      db.prepare("UPDATE accounts SET profile = ?, theme = ?, onboarded = 1 WHERE id = ?")
        .run(JSON.stringify(nextProfile), nextTheme, row.id);
      for (const gift of gifts) insertGift(row, gift);
    });
    res.json({ list: ownerData(accountById.get(row.id)), added: gifts.length });
  });

  app.delete("/api/me", requireOwner, authLimit, async (req, res) => {
    const body = object(req.body);
    if (req.owner.guest ? body.confirm !== "DELETE" : !(await matchesPassword(body.password, req.owner.password_hash))) throw new HttpError(401, "Confirm before deleting your list.");
    // Reject a stale session if a password reset happened while hashing.
    const result = db.prepare("DELETE FROM accounts WHERE id = ? AND password_hash = ?").run(req.owner.id, req.owner.password_hash);
    if (!result.changes) throw new HttpError(409, "Sign in again before deleting your list.");
    disconnectPinterest(req);
    endSession(req, res);
    res.json({ ok: true });
  });

  function ownedItem(req) {
    const row = db.prepare("SELECT * FROM items WHERE id = ? AND account_id = ?").get(req.params.id, req.owner.id);
    if (!row) throw new HttpError(404, "That gift is no longer on your list.");
    return row;
  }

  app.post("/api/me/items", requireOwner, (req, res) => {
    if (getItems.all(req.owner.id).length >= 150) throw new HttpError(400, "Your wishlist can hold up to 150 gifts.");
    const gift = item(req.body, ownsImage(req.owner));
    checkPinImport(gift.pin);
    const id = insertGift(req.owner, gift);
    res.status(201).json({ item: itemJson(db.prepare("SELECT * FROM items WHERE id = ?").get(id)) });
  });

  app.patch("/api/me/items/:id", requireOwner, (req, res) => {
    const row = ownedItem(req);
    const gift = item(req.body, ownsImage(req.owner));
    checkPinImport(gift.pin, [itemJson(row).pin]);
    db.prepare(`
      UPDATE items SET name = ?, kind = ?, category = ?, price = ?, budget = ?, description = ?, store = ?, note = ?, url = ?, image_id = ?, pin = ?, priority = ?
      WHERE id = ? AND account_id = ?
    `).run(gift.name, gift.kind, gift.category, gift.price, gift.budget, gift.description, gift.store, gift.note, gift.url, gift.image || null, gift.pin ? JSON.stringify(gift.pin) : null, Number(gift.priority), row.id, req.owner.id);
    res.json({ item: itemJson(db.prepare("SELECT * FROM items WHERE id = ?").get(row.id)) });
  });

  app.delete("/api/me/items/:id", requireOwner, (req, res) => {
    const row = ownedItem(req);
    db.prepare("DELETE FROM items WHERE id = ? AND account_id = ?").run(row.id, req.owner.id);
    res.json({ ok: true });
  });

  async function savePhoto(account, bytes) {
    let jpeg;
    try {
      jpeg = await sharp(bytes, { limitInputPixels: 16000000 }).rotate().resize({ width: 1200, height: 1200, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer();
    } catch { throw new HttpError(400, "Choose a readable photo."); }
    if (jpeg.length > 750000) throw new HttpError(400, "Choose a smaller photo.");
    const used = db.prepare("SELECT COALESCE(SUM(length(bytes)), 0) AS total FROM images WHERE account_id = ?").get(account.id).total;
    if (used + jpeg.length > 25 * 1024 * 1024) throw new HttpError(400, "Your wishlist photo storage is full.");
    const id = randomUUID();
    db.prepare("INSERT INTO images (id, account_id, bytes, created_at) VALUES (?, ?, ?, ?)").run(id, account.id, jpeg, Date.now());
    return id;
  }

  app.post("/api/me/images", requireOwner, imageLimit, async (req, res) => {
    const body = object(req.body);
    if (typeof body.data !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(body.data)) throw new HttpError(400, "Choose a photo.");
    const bytes = Buffer.from(body.data, "base64");
    if (bytes.length < 16 || bytes.length > 750000 || bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new HttpError(400, "Choose a photo under 750 KB.");
    res.status(201).json({ image: await savePhoto(req.owner, bytes) });
  });

  app.post("/api/me/product-preview", requireOwner, imageLimit, async (req, res) => {
    const body = object(req.body);
    const url = text(body.url, 1500, "Product link", true);
    const product = await previewProduct(url);
    let image = "";
    if (product.image) {
      try {
        const source = await readPublic(product.image, 2000000);
        if (/^image\/(jpeg|png|webp)/i.test(String(source.headers["content-type"] || ""))) image = await savePhoto(req.owner, source.body);
      } catch {}
    }
    res.json({ ...product, image });
  });

  app.get("/api/images/:id", (req, res) => {
    const row = db.prepare("SELECT images.*, accounts.profile, accounts.published FROM images JOIN accounts ON accounts.id = images.account_id WHERE images.id = ?").get(req.params.id);
    if (!row) throw new HttpError(404, "Photo not found.");
    const owner = req.owner?.id === row.account_id;
    const visible = row.published && (profileJson(row).mood.some(value => value.image === row.id) ||
      db.prepare("SELECT 1 FROM items WHERE image_id = ? AND account_id = ?").get(row.id, row.account_id));
    if (!owner && !visible) throw new HttpError(404, "Photo not found.");
    res.type("image/jpeg").send(Buffer.from(row.bytes));
  });

  function publicList(req) {
    const row = findAccount.get(slug(req.params.slug));
    if (!row || (!row.published && row.id !== req.owner?.id)) throw new HttpError(404, "This wishlist is not available.");
    return row;
  }

  app.get("/api/lists/:slug", (req, res) => {
    const row = publicList(req);
    const viewerIsOwner = req.owner?.id === row.id;
    if (viewerIsOwner || req.query.surprise === "1") return res.json({ list: ownerData(row), viewerIsOwner, surprise: true });
    const secret = req.cookies[GUEST_COOKIE];
    const guestHash = validToken(secret) ? hash(secret) : "";
    const claims = new Map(db.prepare(`
      SELECT claims.item_id, claims.guest_hash FROM claims JOIN items ON items.id = claims.item_id WHERE items.account_id = ?
    `).all(row.id).map(claim => [claim.item_id, claim.guest_hash]));
    const items = getItems.all(row.id).map(itemRow => ({
      ...itemJson(itemRow), claimed: claims.has(itemRow.id), claimedByYou: claims.get(itemRow.id) === guestHash && Boolean(guestHash),
    }));
    res.json({ list: listJson(row, items), viewerIsOwner: false });
  });

  const claimLimit = limiter(60000, 30, "Too many claim attempts. Try again in a minute.");

  function claimableItem(req) {
    const row = publicList(req);
    if (req.owner?.id === row.id) throw new HttpError(403, "Your own wishlist is in Surprise Mode.");
    const gift = db.prepare("SELECT id FROM items WHERE id = ? AND account_id = ?").get(req.params.id, row.id);
    if (!gift) throw new HttpError(404, "That gift is no longer on the list.");
    return gift.id;
  }

  app.post("/api/lists/:slug/claims/:id", claimLimit, (req, res) => {
    const id = claimableItem(req);
    const secret = validToken(req.cookies[GUEST_COOKIE]) ? req.cookies[GUEST_COOKIE] : token();
    res.cookie(GUEST_COOKIE, secret, cookieSettings(secure, 365));
    const guestHash = hash(secret);
    const result = db.prepare("INSERT OR IGNORE INTO claims (item_id, guest_hash) VALUES (?, ?)").run(id, guestHash);
    const mine = result.changes > 0 || db.prepare("SELECT guest_hash FROM claims WHERE item_id = ?").get(id)?.guest_hash === guestHash;
    if (!mine) return res.status(409).json({ claimed: true, claimedByYou: false, error: "Someone already claimed this gift." });
    res.json({ claimed: true, claimedByYou: true });
  });

  app.delete("/api/lists/:slug/claims/:id", claimLimit, (req, res) => {
    const id = claimableItem(req);
    const secret = req.cookies[GUEST_COOKIE];
    const existing = db.prepare("SELECT guest_hash FROM claims WHERE item_id = ?").get(id);
    if (!existing) return res.json({ claimed: false, claimedByYou: false });
    if (!validToken(secret) || existing.guest_hash !== hash(secret)) throw new HttpError(403, "Only the person who claimed this gift can undo it.");
    db.prepare("DELETE FROM claims WHERE item_id = ? AND guest_hash = ?").run(id, existing.guest_hash);
    res.json({ claimed: false, claimedByYou: false });
  });

  registerGroups(app, { db, requireOwner, startSession, ownerData, signupLimit, limiter });
  registerSecretSanta(app, { db, requireOwner, limiter });
  registerWhiteElephant(app, { db, requireOwner, limiter });
  const disconnectPinterest = registerPinterest(app, { requireOwner, origin, limiter, config: pinterestConfig, fetcher: pinterestFetch });

  app.use("/api", (_req, _res, next) => next(new HttpError(404, "That request could not be found.")));

  const dist = resolve("dist");
  if (serveDist && existsSync(dist)) {
    app.use(express.static(dist, { index: false, setHeaders: (res, file) => {
      if (file.includes("/assets/")) res.set("Cache-Control", "public, max-age=31536000, immutable");
    } }));
    app.get(/.*/, (req, res) => {
      if (req.path !== "/") res.set("X-Robots-Tag", "noindex");
      res.set("Cache-Control", "no-cache").sendFile(resolve(dist, "index.html"));
    });
  }

  app.use((error, _req, res, _next) => {
    if (error.type === "entity.too.large") return res.status(413).json({ error: "That file is too large." });
    if (error instanceof HttpError) return res.status(error.status).json({ error: error.message });
    if (error instanceof SyntaxError && error.status === 400) return res.status(400).json({ error: "That request could not be read." });
    console.error("Wishlist request failed:", error.message);
    res.status(500).json({ error: "Something went wrong. Please try again." });
  });
  return app;
}
