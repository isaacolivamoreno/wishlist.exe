import { randomUUID, randomInt } from "node:crypto";
import { HttpError, object, text } from "./validation.mjs";
import { transaction } from "./store.mjs";
import { groupHandle } from "./groups.mjs";

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------

// Build an assignment map of giver account id -> recipient account id such
// that nobody draws themselves and no excluded pair (e.g. a couple, a parent
// and child) draws each other in either direction. Returns null when the
// constraints cannot be satisfied, so the caller can report it plainly.
export function drawSanta(ids, exclusions = []) {
  if (ids.length < 2 || new Set(ids).size !== ids.length) return null;
  const blocked = new Map(ids.map(id => [id, new Set([id])]));
  for (const [a, b] of exclusions) {
    if (blocked.has(a) && blocked.has(b)) {
      blocked.get(a).add(b);
      blocked.get(b).add(a);
    }
  }
  function shuffle(values) {
    const result = values.slice();
    for (let i = result.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }

  // Rejection sampling gives ordinary draws a uniformly random valid pairing.
  for (let attempt = 0; attempt < 64; attempt++) {
    const recipients = shuffle(ids);
    if (ids.every((giver, i) => !blocked.get(giver).has(recipients[i]))) {
      return Object.fromEntries(ids.map((giver, i) => [giver, recipients[i]]));
    }
  }

  // Dense or impossible exclusion sets need a bounded matching algorithm.
  // An augmenting path can reassign earlier matches without enumerating permutations.
  const recipientFor = new Map();
  const giverFor = new Map();
  const candidates = shuffle(ids);
  for (const root of shuffle(ids)) {
    const queue = [root];
    const visitedGivers = new Set(queue);
    const predecessor = new Map();
    let freeRecipient = null;
    for (let index = 0; index < queue.length && freeRecipient === null; index++) {
      const giver = queue[index];
      const start = randomInt(candidates.length);
      for (let offset = 0; offset < candidates.length; offset++) {
        const recipient = candidates[(start + offset) % candidates.length];
        if (predecessor.has(recipient) || blocked.get(giver).has(recipient)) continue;
        predecessor.set(recipient, giver);
        if (!giverFor.has(recipient)) {
          freeRecipient = recipient;
          break;
        }
        const previousGiver = giverFor.get(recipient);
        if (!visitedGivers.has(previousGiver)) {
          visitedGivers.add(previousGiver);
          queue.push(previousGiver);
        }
      }
    }
    if (freeRecipient === null) return null;
    let recipient = freeRecipient;
    while (recipient !== undefined) {
      const giver = predecessor.get(recipient);
      const previous = recipientFor.get(giver);
      recipientFor.set(giver, recipient);
      giverFor.set(recipient, giver);
      recipient = previous;
    }
  }
  return Object.fromEntries(recipientFor);
}

// ---------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------

const santaLimitMessage = "Too many Secret Santa changes. Try again in a minute.";

export function registerSecretSanta(app, { db, requireOwner, limiter }) {
  const santaLimit = limiter(60000, 30, santaLimitMessage);
  const getSanta = db.prepare("SELECT * FROM secret_santas WHERE group_id = ?");
  const getGroup = db.prepare("SELECT * FROM groups WHERE handle = ?");
  const membership = db.prepare("SELECT 1 FROM group_members WHERE group_id = ? AND account_id = ?");
  const getAssignments = db.prepare("SELECT giver_id, recipient_id FROM secret_santa_assignments WHERE santa_id = ?");
  const publishedMembers = db.prepare(`
    SELECT group_members.account_id, group_members.first_name, group_members.last_name, accounts.slug, accounts.profile
    FROM group_members JOIN accounts ON accounts.id = group_members.account_id
    WHERE group_members.group_id = ? AND accounts.published = 1
    ORDER BY group_members.first_name COLLATE NOCASE, group_members.last_name COLLATE NOCASE
  `);

  function findGroup(handle) {
    const group = getGroup.get(groupHandle(handle));
    if (!group) throw new HttpError(404, "We couldn't find this group. Check the group name or invite link.");
    return group;
  }

  function groupForOwner(req, handle) {
    const group = findGroup(handle);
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

  // Each authenticated participant receives only their own assignment.
  // The organizer also receives the eligible members, participants and exclusions.
  function publicSanta(group, santa, owner) {
    const eligible = publishedMembers.all(group.id).map(memberSummary);
    const eligibleById = new Map(eligible.map(member => [member.accountId, member]));
    const assignments = santa?.status === "drawn" ? getAssignments.all(santa.id) : [];
    const givers = new Set(assignments.map(assignment => assignment.giver_id));
    const drawn = santa?.status === "drawn";
    const valid = drawn && assignments.length >= 2 && assignments.length === santa.drawn_count &&
      assignments.every(({ giver_id, recipient_id }) => giver_id !== recipient_id &&
        eligibleById.has(giver_id) && eligibleById.has(recipient_id) && givers.has(recipient_id));
    const mine = valid ? assignments.find(assignment => assignment.giver_id === owner?.id) : null;
    const recipient = mine ? eligibleById.get(mine.recipient_id) : null;
    const canManage = group.owner_id === owner?.id;
    const exclusions = canManage ? exclusionsOf(santa) : [];
    return {
      status: drawn && !valid ? "needs-reset" : santa?.status || "none",
      title: santa?.title || "Secret Santa",
      budget: santa?.budget ?? null,
      deadline: santa?.deadline || "",
      message: santa?.message || "",
      eligible: canManage ? eligible : [],
      exclusions: drawn ? exclusions : exclusions.filter(([a,b]) => eligibleById.has(a) && eligibleById.has(b)),
      participants: valid && canManage ? eligible.filter(member => givers.has(member.accountId)) : [],
      participantCount: drawn ? santa.drawn_count : 0,
      drawnAt: santa?.drawn_at || null,
      signedIn: Boolean(owner),
      isMember: Boolean(owner && membership.get(group.id, owner.id)),
      isParticipant: Boolean(recipient),
      myRecipient: recipient ? {
        firstName: recipient.firstName,
        lastName: recipient.lastName,
        slug: recipient.slug,
        title: recipient.title,
      } : null,
      canManage,
    };
  }

  function exclusionsOf(santa) {
    if (!santa) return [];
    return db.prepare("SELECT account_a, account_b FROM secret_santa_exclusions WHERE santa_id = ?").all(santa.id)
      .map(({ account_a, account_b }) => [account_a, account_b]);
  }

  function validateDetails(body) {
    const input = object(body);
    const title = text(input.title, 60, "Secret Santa title", true) || "Secret Santa";
    const deadline = text(input.deadline, 30, "Deadline");
    if (deadline) {
      const date = new Date(deadline + "T00:00:00Z");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(deadline) || !Number.isFinite(date.getTime()) ||
          date.toISOString().slice(0,10) !== deadline) throw new HttpError(400, "Pick a valid deadline date.");
    }
    let budget = null;
    if (input.budget !== null && input.budget !== undefined && input.budget !== "") {
      if (typeof input.budget !== "number" && (typeof input.budget !== "string" || !input.budget.trim())) {
        throw new HttpError(400, "Enter a valid gift budget.");
      }
      budget = Number(input.budget);
      if (!Number.isFinite(budget) || budget < 0 || budget > 1000000) throw new HttpError(400, "Enter a valid gift budget.");
    }
    return { title, deadline, budget, message: text(input.message, 500, "Note for participants") };
  }

  function validateExclusions(exclusions, eligibleIds) {
    if (!Array.isArray(exclusions) || exclusions.length > 40) {
      throw new HttpError(400, "Choose up to 40 exclusion pairs.");
    }
    const seen = new Set();
    const pairs = [];
    for (const pair of exclusions) {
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
    const group = findGroup(req.params.handle);
    const santa = getSanta.get(group.id);
    res.json({ santa: publicSanta(group, santa, req.owner) });
  });

  // PUT /api/groups/:handle/secret-santa — create or edit the draft draw.
  app.put("/api/groups/:handle/secret-santa", requireOwner, santaLimit, (req, res) => {
    const group = groupForOwner(req, req.params.handle);
    const details = validateDetails(req.body);
    const eligible = publishedMembers.all(group.id);
    const existing = getSanta.get(group.id);
    const existingExclusions = exclusionsOf(existing);
    const eligibleIds = new Set(eligible.map(row => row.account_id));
    let exclusions;
    if (existing?.status === "drawn") {
      exclusions = existingExclusions;
      if (req.body.exclusions !== undefined) {
        const knownIds = new Set([...eligibleIds, ...existingExclusions.flat()]);
        const requested = validateExclusions(req.body.exclusions, knownIds);
        const keys = pairs => pairs.map(pair => pair.join(":")).sort().join("|");
        if (keys(requested) !== keys(existingExclusions)) throw new HttpError(409, "Reset the draw before changing exclusions.");
      }
    } else {
      const requested = req.body.exclusions === undefined
        ? existingExclusions.filter(([a,b]) => eligibleIds.has(a) && eligibleIds.has(b))
        : req.body.exclusions;
      exclusions = validateExclusions(requested, eligibleIds);
    }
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
    if (!assignment) throw new HttpError(400, "Those exclusions prevent a complete draw. Remove some pairs and try again.");
    transaction(db, () => {
      db.prepare("UPDATE secret_santas SET status = 'drawn', drawn_at = ?, drawn_count = ? WHERE id = ?").run(Date.now(), eligible.length, santa.id);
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
      db.prepare("UPDATE secret_santas SET status = 'draft', drawn_at = NULL, drawn_count = 0 WHERE id = ?").run(santa.id);
    });
    res.json({ santa: publicSanta(group, getSanta.get(group.id), req.owner) });
  });
}
