import { randomUUID, randomInt } from "node:crypto";
import { HttpError, object, text } from "./validation.mjs";
import { transaction } from "./store.mjs";

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------

// Build an assignment map of giver account id -> recipient account id such
// that nobody draws themselves and no excluded pair (e.g. a couple, a parent
// and child) draws each other in either direction. Returns null when the
// constraints cannot be satisfied, so the caller can report it plainly.
export function drawSanta(ids, exclusions = []) {
  const blocked = new Map(ids.map(id => [id, new Set([id])]));
  for (const [a, b] of exclusions) {
    if (blocked.has(a) && blocked.has(b)) {
      blocked.get(a).add(b);
      blocked.get(b).add(a);
    }
  }
  const assignment = new Map();
  const used = new Set();

  function pick(giver) {
    const options = ids.filter(id => !blocked.get(giver).has(id) && !used.has(id));
    for (let i = options.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [options[i], options[j]] = [options[j], options[i]];
    }
    for (const candidate of options) {
      assignment.set(giver, candidate);
      used.add(candidate);
      const rest = ids.filter(id => !assignment.has(id));
      if (rest.every(id => {
        const remaining = ids.filter(other => !used.has(other) && !blocked.get(id).has(other));
        return remaining.length > 0;
      }) && solve(rest)) return true;
      assignment.delete(giver);
      used.delete(candidate);
    }
    return false;
  }

  // Pick the most constrained giver first so dead ends surface early.
  function solve(remaining) {
    if (!remaining.length) return true;
    const next = remaining.slice().sort((a, b) =>
      ids.filter(id => !used.has(id) && !blocked.get(a).has(id)).length -
      ids.filter(id => !used.has(id) && !blocked.get(b).has(id)).length)[0];
    return pick(next);
  }

  return solve(ids.slice()) ? Object.fromEntries(assignment) : null;
}

// ---------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------

const santaLimitMessage = "Too many Secret Santa changes. Try again in a minute.";

export function registerSecretSanta(app, { db, requireOwner, limiter }) {
  const santaLimit = limiter(60000, 30, santaLimitMessage);
  const getSanta = db.prepare("SELECT * FROM secret_santas WHERE group_id = ?");
  const getGroup = db.prepare("SELECT * FROM groups WHERE handle = ?");
  const accountById = db.prepare("SELECT * FROM accounts WHERE id = ?");
  const publishedMembers = db.prepare(`
    SELECT group_members.account_id, group_members.first_name, group_members.last_name, accounts.slug, accounts.profile
    FROM group_members JOIN accounts ON accounts.id = group_members.account_id
    WHERE group_members.group_id = ? AND accounts.published = 1
    ORDER BY group_members.first_name COLLATE NOCASE, group_members.last_name COLLATE NOCASE
  `);

  function groupForOwner(req, handle) {
    const group = getGroup.get(handle);
    if (!group) throw new HttpError(404, "We couldn't find this group. Check the group name or invite link.");
    if (group.owner_id !== req.owner.id) throw new HttpError(403, "Only the group creator can manage the Secret Santa draw.");
    return group;
  }

  function memberSummary(row) {
    return {
      accountId: row.account_id,
      firstName: row.first_name,
      lastName: row.last_name,
      slug: row.slug,
      title: JSON.parse(row.profile).title || row.first_name + "'s wishlist",
    };
  }

  // Public shape: everything except assignments and who is in the draw's
  // participant list, so a viewer can see that a draw exists without
  // learning who is giving to whom. The owner additionally sees who is
  // eligible and which exclusions are set, but never the assignments.
  function publicSanta(group, santa, owner) {
    const eligible = publishedMembers.all(group.id).map(memberSummary);
    const mine = santa && owner ? db.prepare(`
      SELECT secret_santa_assignments.recipient_id, accounts.slug AS recipient_slug, accounts.profile AS recipient_profile,
             group_members.first_name AS recipient_first, group_members.last_name AS recipient_last
      FROM secret_santa_assignments
      JOIN accounts ON accounts.id = secret_santa_assignments.recipient_id
      LEFT JOIN group_members ON group_members.group_id = ? AND group_members.account_id = secret_santa_assignments.recipient_id
      WHERE secret_santa_assignments.santa_id = ? AND secret_santa_assignments.giver_id = ?
    `).get(group.id, santa.id, owner.id) : null;
    const drawn = santa?.status === "drawn";
    const isParticipant = drawn && Boolean(mine);
    return {
      status: santa ? santa.status : "none",
      title: santa?.title || "Secret Santa",
      budget: santa?.budget ?? null,
      deadline: santa?.deadline || "",
      message: santa?.message || "",
      eligible: group.owner_id === owner?.id ? eligible : [],
      exclusions: group.owner_id === owner?.id ? exclusionsOf(santa) : [],
      participants: drawn && group.owner_id === owner?.id ? eligible.filter(member => isParticipantOf(santa, member.accountId)) : [],
      drawnAt: santa?.drawn_at || null,
      isParticipant,
      myRecipient: mine ? {
        firstName: mine.recipient_first || "",
        lastName: mine.recipient_last || "",
        slug: mine.recipient_slug,
        title: mine.recipient_profile ? JSON.parse(mine.recipient_profile).title || "" : "",
      } : null,
      canManage: group.owner_id === owner?.id,
    };
  }

  function exclusionsOf(santa) {
    if (!santa) return [];
    return db.prepare("SELECT account_a, account_b FROM secret_santa_exclusions WHERE santa_id = ?").all(santa.id)
      .map(({ account_a, account_b }) => [account_a, account_b]);
  }

  function isParticipantOf(santa, accountId) {
    return Boolean(db.prepare("SELECT 1 FROM secret_santa_assignments WHERE santa_id = ? AND giver_id = ?").get(santa.id, accountId));
  }

  function validateDetails(body) {
    const input = object(body);
    const title = text(input.title, 60, "Secret Santa title", true) || "Secret Santa";
    const deadline = text(input.deadline, 30, "Deadline");
    if (deadline && !/^\d{4}-\d{2}-\d{2}$/.test(deadline)) throw new HttpError(400, "Pick a deadline date.");
    let budget = null;
    if (input.budget !== null && input.budget !== undefined && input.budget !== "") {
      budget = Number(input.budget);
      if (!Number.isFinite(budget) || budget < 0 || budget > 1000000) throw new HttpError(400, "Enter a valid gift budget.");
    }
    return { title, deadline, budget, message: text(input.message, 500, "Note for participants") };
  }

  function validateExclusions(body, eligibleIds) {
    if (!Array.isArray(body.exclusions) || body.exclusions.length > 40) {
      throw new HttpError(400, "Choose up to 40 exclusion pairs.");
    }
    const seen = new Set();
    const pairs = [];
    for (const pair of body.exclusions) {
      if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== "string" || typeof pair[1] !== "string" ||
          pair[0] === pair[1] || !eligibleIds.has(pair[0]) || !eligibleIds.has(pair[1])) {
        throw new HttpError(400, "Exclusions must be pairs of people in the draw.");
      }
      const key = [pair[0], pair[1]].sort().join(":");
      if (seen.has(key)) continue;
      seen.add(key);
      pairs.push([pair[0], pair[1]].sort());
    }
    return pairs;
  }

  function saveDetails(group, details, exclusions) {
    return transaction(db, () => {
      const existing = getSanta.get(group.id);
      const id = existing?.id || randomUUID();
      db.prepare(`
        INSERT INTO secret_santas (id, group_id, title, budget, deadline, message, status, created_at, drawn_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(group_id) DO UPDATE SET title = excluded.title, budget = excluded.budget,
          deadline = excluded.deadline, message = excluded.message
      `).run(id, group.id, details.title, details.budget, details.deadline, details.message, existing?.status || "draft", existing?.created_at || Date.now(), existing?.drawn_at || null);
      db.prepare("DELETE FROM secret_santa_exclusions WHERE santa_id = ?").run(id);
      const insert = db.prepare("INSERT INTO secret_santa_exclusions (santa_id, account_a, account_b) VALUES (?, ?, ?)");
      for (const [a, b] of exclusions) insert.run(id, a, b);
      return getSanta.get(group.id);
    });
  }

  // GET /api/groups/:handle/secret-santa — the group page shows only the
  // public summary plus, for a signed-in participant, their own recipient.
  app.get("/api/groups/:handle/secret-santa", (req, res) => {
    const group = getGroup.get(req.params.handle);
    if (!group) throw new HttpError(404, "We couldn't find this group. Check the group name or invite link.");
    const santa = getSanta.get(group.id);
    res.json({ santa: publicSanta(group, santa, req.owner) });
  });

  // PUT /api/groups/:handle/secret-santa — create or edit the draft draw.
  app.put("/api/groups/:handle/secret-santa", requireOwner, santaLimit, (req, res) => {
    const group = groupForOwner(req, req.params.handle);
    const details = validateDetails(req.body);
    const eligible = publishedMembers.all(group.id);
    const exclusions = validateExclusions(req.body, new Set(eligible.map(row => row.account_id)));
    const santa = saveDetails(group, details, exclusions);
    res.json({ santa: publicSanta(group, santa, req.owner) });
  });

  // POST /api/groups/:handle/secret-santa/draw — reveal assignments.
  app.post("/api/groups/:handle/secret-santa/draw", requireOwner, santaLimit, (req, res) => {
    const group = groupForOwner(req, req.params.handle);
    const eligible = publishedMembers.all(group.id).map(row => row.account_id);
    if (eligible.length < 2) throw new HttpError(400, "Add at least two published wishlists before drawing names.");
    const santa = getSanta.get(group.id);
    if (!santa) throw new HttpError(400, "Set up the Secret Santa details first.");
    if (santa.status === "drawn") throw new HttpError(409, "Names have already been drawn. Reset the draw to draw again.");
    const pairs = exclusionsOf(santa).filter(([a, b]) => eligible.includes(a) && eligible.includes(b));
    const assignment = drawSanta(eligible, pairs);
    if (!assignment) throw new HttpError(400, "Those exclusions leave nobody to draw. Remove a couple of pairs and try again.");
    transaction(db, () => {
      db.prepare("UPDATE secret_santas SET status = 'drawn', drawn_at = ? WHERE id = ?").run(Date.now(), santa.id);
      const insert = db.prepare("INSERT INTO secret_santa_assignments (santa_id, giver_id, recipient_id) VALUES (?, ?, ?)");
      for (const [giver, recipient] of Object.entries(assignment)) insert.run(santa.id, giver, recipient);
    });
    res.json({ santa: publicSanta(group, getSanta.get(group.id), req.owner) });
  });

  // POST /api/groups/:handle/secret-santa/reset — back to a fresh draft,
  // keeping the title, budget, deadline, message and exclusions.
  app.post("/api/groups/:handle/secret-santa/reset", requireOwner, santaLimit, (req, res) => {
    const group = groupForOwner(req, req.params.handle);
    const santa = getSanta.get(group.id);
    if (!santa) throw new HttpError(404, "No Secret Santa draw exists for this group yet.");
    if (santa.status !== "drawn") throw new HttpError(400, "Names have not been drawn yet.");
    transaction(db, () => {
      db.prepare("DELETE FROM secret_santa_assignments WHERE santa_id = ?").run(santa.id);
      db.prepare("UPDATE secret_santas SET status = 'draft', drawn_at = NULL WHERE id = ?").run(santa.id);
    });
    res.json({ santa: publicSanta(group, getSanta.get(group.id), req.owner) });
  });
}
