import { randomUUID, randomBytes } from "node:crypto";
import { defaultProfile, defaultTheme } from "../shared/model.js";
import { HttpError, object, text } from "./validation.mjs";
import { transaction } from "./store.mjs";

export function groupHandle(value) {
  return String(value || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");
}
function groupName(value) {
  const name = text(value, 60, "Group name", true);
  const handle = groupHandle(name);
  if (handle.length < 3) throw new HttpError(400, "Choose a unique group name with at least three letters or numbers.");
  return { name, handle };
}
function memberName(body) {
  const firstName = text(body.firstName, 40, "First name", true);
  const lastName = text(body.lastName, 50, "Last name", true);
  const memberKey = (firstName + " " + lastName).normalize("NFKC").toLocaleLowerCase("en").replace(/\s+/g, " ");
  return { firstName, lastName, memberKey };
}

export function registerGroups(app, { db, requireOwner, startSession, ownerData, signupLimit, limiter }) {
  const groupByHandle = db.prepare("SELECT * FROM groups WHERE handle = ?");
  const accountById = db.prepare("SELECT * FROM accounts WHERE id = ?");
  const membership = db.prepare("SELECT * FROM group_members WHERE group_id = ? AND account_id = ?");
  const joinLimit = limiter(60*60000, 40, "Too many group changes from this connection. Try again later.");
  const groupLimit = limiter(60000, 30, "Too many group changes. Try again in a minute.");

  function getGroup(handle) {
    const row = groupByHandle.get(groupHandle(handle));
    if (!row) throw new HttpError(404, "We couldn't find this group. Check the group name or invite link.");
    return row;
  }

  function createGuest(name) {
    const id = randomUUID();
    const slug = "guest-" + randomBytes(12).toString("hex");
    db.prepare(`
      INSERT INTO accounts (id, slug, password_hash, recovery_hash, profile, theme, guest, published, created_at)
      VALUES (?, ?, '', '', ?, ?, 1, 1, ?)
    `).run(id, slug, JSON.stringify({...defaultProfile,displayName:name}), JSON.stringify(defaultTheme), Date.now());
    return accountById.get(id);
  }

  function join(group, row, names) {
    const existing = membership.get(group.id, row.id);
    if (row.guest && !existing && db.prepare("SELECT 1 FROM group_members WHERE account_id = ?").get(row.id)) {
      throw new HttpError(409, "Save your wishlist as an account to reuse it in another group.");
    }
    const duplicate = db.prepare("SELECT account_id FROM group_members WHERE group_id = ? AND member_key = ?").get(group.id, names.memberKey);
    if (duplicate && duplicate.account_id !== row.id) throw new HttpError(409, "That name is already in this group. Use a nickname or middle initial to make it unique.");
    db.prepare(`
      INSERT INTO group_members (group_id, account_id, first_name, last_name, member_key, joined_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(group_id, account_id) DO UPDATE SET first_name = excluded.first_name, last_name = excluded.last_name, member_key = excluded.member_key
    `).run(group.id, row.id, names.firstName, names.lastName, names.memberKey, Date.now());
  }

  function groupJson(group, owner) {
    const members = db.prepare(`
      SELECT group_members.first_name, group_members.last_name, accounts.slug, accounts.profile, accounts.published, accounts.id
      FROM group_members JOIN accounts ON accounts.id = group_members.account_id
      WHERE group_members.group_id = ? AND (accounts.published = 1 OR accounts.id = ?)
      ORDER BY group_members.first_name COLLATE NOCASE, group_members.last_name COLLATE NOCASE
    `).all(group.id, owner?.id || "").map(row => ({
      firstName: row.first_name, lastName: row.last_name, slug: row.slug,
      title: JSON.parse(row.profile).title || row.first_name + "'s wishlist",
      published: Boolean(row.published), isMe: row.id === owner?.id,
    }));
    return { name: group.name, handle: group.handle, members, isMember: Boolean(owner && membership.get(group.id, owner.id)), isOwner: group.owner_id === owner?.id, signedIn: Boolean(owner), guest: Boolean(owner?.guest), draft: Boolean(owner?.draft) };
  }

  app.get("/api/groups/:handle", (req, res) => res.json({ group: groupJson(getGroup(req.params.handle), req.owner) }));

  app.post("/api/groups", joinLimit, groupLimit, (req, res) => {
    if (req.owner?.draft) throw new HttpError(403, "Save your personal wishlist as an account before adding it to a group.");
    const body = object(req.body);
    const groupDetails = groupName(body.name);
    const names = memberName(body);
    if (groupByHandle.get(groupDetails.handle)) throw new HttpError(409, "That group name already exists. Choose another name.");
    const result = transaction(db, () => {
      const row = req.owner || createGuest(names.firstName + " " + names.lastName);
      if (row.guest && db.prepare("SELECT 1 FROM group_members WHERE account_id = ?").get(row.id)) {
        throw new HttpError(409, "Save your wishlist as an account before creating another group.");
      }
      const id = randomUUID();
      db.prepare("INSERT INTO groups (id, handle, name, owner_id, created_at) VALUES (?, ?, ?, ?, ?)").run(id, groupDetails.handle, groupDetails.name, row.id, Date.now());
      const group = groupByHandle.get(groupDetails.handle);
      join(group, row, names);
      db.prepare("UPDATE accounts SET published = 1 WHERE id = ?").run(row.id);
      return { group, row:accountById.get(row.id) };
    });
    if (!req.owner) startSession(result.row, res);
    res.status(201).json({ group: groupJson(result.group, result.row), list: ownerData(result.row) });
  });

  app.post("/api/groups/:handle/join", joinLimit, groupLimit, (req, res) => {
    if (req.owner?.draft) throw new HttpError(403, "Save your personal wishlist as an account before adding it to a group.");
    const group = getGroup(req.params.handle);
    const names = memberName(object(req.body));
    const row = transaction(db, () => {
      const member = req.owner || createGuest(names.firstName + " " + names.lastName);
      join(group, member, names);
      db.prepare("UPDATE accounts SET published = 1 WHERE id = ?").run(member.id);
      return accountById.get(member.id);
    });
    if (!req.owner) startSession(row, res);
    res.json({ group: groupJson(group, row), list: ownerData(row) });
  });

  app.get("/api/me/groups", requireOwner, (req, res) => {
    const groups = db.prepare(`
      SELECT DISTINCT groups.* FROM groups LEFT JOIN group_members ON group_members.group_id = groups.id
      WHERE group_members.account_id = ? OR groups.owner_id = ? ORDER BY groups.created_at DESC
    `).all(req.owner.id, req.owner.id).map(group => groupJson(group, req.owner));
    res.json({ groups });
  });

  app.delete("/api/me/groups/:handle/membership", requireOwner, (req, res) => {
    const group = getGroup(req.params.handle);
    db.prepare("DELETE FROM group_members WHERE group_id = ? AND account_id = ?").run(group.id, req.owner.id);
    res.json({ ok: true });
  });

  app.delete("/api/me/groups/:handle", requireOwner, (req, res) => {
    const group = getGroup(req.params.handle);
    if (group.owner_id !== req.owner.id) throw new HttpError(403, "Only the group creator can remove this group.");
    db.prepare("DELETE FROM groups WHERE id = ?").run(group.id);
    res.json({ ok: true });
  });
}
