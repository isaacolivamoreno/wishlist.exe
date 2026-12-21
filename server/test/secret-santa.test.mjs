import { test } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../app.mjs";
import { openStore } from "../store.mjs";
import { drawSanta } from "../secret-santa.mjs";

async function setup(fn, options = {}) {
  const db = openStore(":memory:");
  const app = createApp({ db, serveDist: false, limits: false, ...options });
  const server = await new Promise((resolve, reject) => { const s = app.listen(0, "127.0.0.1", error => error ? reject(error) : resolve(s)); });
  const base = "http://127.0.0.1:" + server.address().port;
  const client = () => {
    const cookies = new Map();
    return async (path, method = "GET", body, { origin = "http://localhost:5173" } = {}) => {
      const response = await fetch(base + "/api" + path, {
        method,
        headers: { Origin: origin, Cookie: [...cookies.entries()].map(([k, v]) => k + "=" + v).join("; "), ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      for (const raw of response.headers.getSetCookie()) {
        const [entry] = raw.split(";");
        const index = entry.indexOf("=");
        cookies.set(entry.slice(0, index), entry.slice(index + 1));
      }
      return { status: response.status, body: await response.json().catch(() => ({})), headers: response.headers };
    };
  };
  try { await fn(client, db); }
  finally { await new Promise(resolve => server.close(resolve)); db.close(); }
}

async function family(client) {
  const owner = client(), maya = client(), june = client(), priya = client(), outsider = client();
  assert.equal((await owner("/groups", "POST", { name: "Oliva family", firstName: "Isaac", lastName: "Oliva" })).status, 201);
  assert.equal((await maya("/groups/oliva-family/join", "POST", { firstName: "Maya", lastName: "Johnson" })).status, 200);
  assert.equal((await june("/groups/oliva-family/join", "POST", { firstName: "June", lastName: "Oliva" })).status, 200);
  assert.equal((await priya("/groups/oliva-family/join", "POST", { firstName: "Priya", lastName: "Patel" })).status, 200);
  return { owner, maya, june, priya, outsider };
}

test("secret santa draws only among published members, hides assignments, and reveals each recipient only to their giver", async () => setup(async client => {
  const { owner, maya, june, priya, outsider } = await family(client);

  const before = await outsider("/groups/oliva-family/secret-santa");
  assert.equal(before.status, 200);
  assert.equal(before.body.santa.status, "none");
  assert.equal(before.body.santa.canManage, false);
  assert.deepEqual(before.body.santa.eligible, []);

  assert.equal((await outsider("/groups/oliva-family/secret-santa", "PUT", { title: "Holiday Secret Santa" })).status, 401);
  assert.equal((await maya("/groups/oliva-family/secret-santa", "PUT", { title: "Holiday Secret Santa" })).status, 403);

  const created = await owner("/groups/oliva-family/secret-santa", "PUT", { title: "Holiday Secret Santa", budget: 25, deadline: "2026-12-20", message: "Wrap it nicely.", exclusions: [] });
  assert.equal(created.status, 200);
  assert.equal(created.body.santa.status, "draft");
  assert.equal(created.body.santa.canManage, true);
  assert.equal(created.body.santa.eligible.length, 4);
  assert.equal(created.body.santa.myRecipient, null);

  const drawn = await owner("/groups/oliva-family/secret-santa/draw", "POST");
  assert.equal(drawn.status, 200);
  assert.equal(drawn.body.santa.status, "drawn");
  assert.ok(drawn.body.santa.isParticipant);
  assert.ok(drawn.body.santa.myRecipient?.slug);
  const ownerRecipient = drawn.body.santa.myRecipient.slug;

  // Other members see only their own recipient, never anyone else's.
  const mayaView = await maya("/groups/oliva-family/secret-santa");
  assert.equal(mayaView.body.santa.status, "drawn");
  assert.ok(mayaView.body.santa.myRecipient?.slug);
  assert.notEqual(mayaView.body.santa.myRecipient.slug, ownerRecipient);
  assert.deepEqual(mayaView.body.santa.eligible, []);
  const juneView = await june("/groups/oliva-family/secret-santa");
  const priyaView = await priya("/groups/oliva-family/secret-santa");
  const recipients = [ownerRecipient, mayaView.body.santa.myRecipient.slug, juneView.body.santa.myRecipient.slug, priyaView.body.santa.myRecipient.slug];
  assert.equal(new Set(recipients).size, 4, "everyone gets a different recipient");

  // Anonymous viewers get no assignments at all.
  const anon = await outsider("/groups/oliva-family/secret-santa");
  assert.equal(anon.body.santa.myRecipient, null);
  assert.equal(anon.body.santa.isParticipant, false);

  // Nobody draws themselves.
  const ownerAccount = (await owner("/me/groups")).body.groups[0].members.find(member => member.isMe);
  assert.notEqual(ownerRecipient, ownerAccount.slug);
  assert.notEqual(mayaView.body.santa.myRecipient.slug, (await maya("/me")).body.list.slug);
  assert.notEqual(juneView.body.santa.myRecipient.slug, (await june("/me")).body.list.slug);
  assert.notEqual(priyaView.body.santa.myRecipient.slug, (await priya("/me")).body.list.slug);

  // Drawing again is refused; reset restores a hidden draft.
  assert.equal((await owner("/groups/oliva-family/secret-santa/draw", "POST")).status, 409);
  assert.equal((await maya("/groups/oliva-family/secret-santa/reset", "POST")).status, 403);
  const reset = await owner("/groups/oliva-family/secret-santa/reset", "POST");
  assert.equal(reset.status, 200);
  assert.equal(reset.body.santa.status, "draft");
  assert.equal(reset.body.santa.myRecipient, null);
  assert.equal((await maya("/groups/oliva-family/secret-santa")).body.santa.myRecipient, null);
}));

test("secret santa honors exclusions and rejects impossible exclusion sets", async () => setup(async client => {
  const { owner, maya, june, priya } = await family(client);
  const set = await owner("/groups/oliva-family/secret-santa", "PUT", { title: "Test" });
  const eligible = set.body.santa.eligible;
  assert.equal(eligible.length, 4);
  const [a, b, c, d] = eligible.map(member => member.accountId);
  // a and b may not draw each other, so each of them must draw c or d.
  const withExclusion = await owner("/groups/oliva-family/secret-santa", "PUT", { title: "Test", exclusions: [[a, b]] });
  assert.equal(withExclusion.status, 200);
  assert.deepEqual(withExclusion.body.santa.exclusions, [[a, b].sort()]);
  const drawn = await owner("/groups/oliva-family/secret-santa/draw", "POST");
  assert.equal(drawn.status, 200);
  const byId = new Map(eligible.map(member => [member.accountId, member]));
  const others = new Set([byId.get(c).slug, byId.get(d).slug]);
  assert.ok(others.has(drawn.body.santa.myRecipient.slug), "first eligible member draws c or d");
  // Whichever client owns the second eligible account must also draw c or d.
  const bySlug = new Map();
  for (const c of [owner, maya, june, priya]) bySlug.set((await c("/me")).body.list.slug, c);
  const secondView = await bySlug.get(eligible[1].slug)("/groups/oliva-family/secret-santa");
  assert.ok(others.has(secondView.body.santa.myRecipient.slug), "second eligible member draws c or d");
  // Blocking one person from everyone else leaves no valid draw.
  await owner("/groups/oliva-family/secret-santa/reset", "POST");
  const impossible = await owner("/groups/oliva-family/secret-santa", "PUT", { title: "Test", exclusions: [[a, b], [a, c], [a, d]] });
  assert.equal(impossible.status, 200);
  assert.equal((await owner("/groups/oliva-family/secret-santa/draw", "POST")).status, 400);
  // An exclusion naming a non-member is rejected.
  assert.equal((await owner("/groups/oliva-family/secret-santa", "PUT", { title: "Test", exclusions: [[a, "not-a-member"]] })).status, 400);
  assert.equal((await owner("/groups/oliva-family/secret-santa", "PUT", { title: "Test", exclusions: [[a, a]] })).status, 400);
}));

test("secret santa requires at least two published members to draw", async () => setup(async client => {
  const owner = client();
  assert.equal((await owner("/groups", "POST", { name: "Solo group", firstName: "Only", lastName: "Person" })).status, 201);
  assert.equal((await owner("/groups/solo-group/secret-santa", "PUT", { title: "Alone" })).status, 200);
  assert.equal((await owner("/groups/solo-group/secret-santa/draw", "POST")).status, 400);
  assert.equal((await owner("/groups/missing-group/secret-santa", "PUT", { title: "Nope" })).status, 404);
}));

test("drawSanta produces derangements and respects exclusions, or returns null", () => {
  const ids = ["a", "b", "c", "d"];
  for (let i = 0; i < 100; i++) {
    const draw = drawSanta(ids);
    assert.deepEqual(Object.keys(draw).sort(), ids);
    assert.deepEqual(Object.values(draw).sort(), ids);
    for (const id of ids) assert.notEqual(draw[id], id);
  }
  for (let i = 0; i < 100; i++) {
    const draw = drawSanta(ids, [["a", "b"], ["c", "d"]]);
    assert.ok(draw, "a valid draw exists");
    assert.ok(["c", "d"].includes(draw.a), "a must draw c or d");
    assert.ok(["a", "b"].includes(draw.c), "c must draw a or b");
  }
  assert.equal(drawSanta(["a", "b"], [["a", "b"]]), null);
  assert.equal(drawSanta(["a"]), null);
});

test("secret santa validates setup and keeps exclusions fixed after names are drawn", async () => setup(async client => {
  const { owner } = await family(client);
  const path = "/groups/oliva-family/secret-santa";
  assert.equal((await owner(path, "PUT", { title: "Exchange", deadline: "2026-02-31" })).status, 400);
  assert.equal((await owner(path, "PUT", { title: "Exchange", budget: true })).status, 400);
  const draft = await owner(path, "PUT", { title: "Exchange" });
  assert.equal(draft.status, 200);
  const [a, b] = draft.body.santa.eligible.map(member => member.accountId);
  assert.equal((await owner(path, "PUT", { title: "Exchange", exclusions: [[a, b]] })).status, 200);
  const draw = await owner(path + "/draw", "POST");
  assert.equal(draw.status, 200);
  assert.equal(draw.body.santa.participantCount, 4);
  assert.equal((await owner(path, "PUT", { title: "Exchange", exclusions: [] })).status, 409);
  const edit = await owner(path, "PUT", { title: "Exchange update", message: "Bring your gift to dinner." });
  assert.equal(edit.status, 200);
  assert.deepEqual(edit.body.santa.exclusions, [[a, b].sort()]);
  assert.deepEqual(edit.body.santa.myRecipient, draw.body.santa.myRecipient);
  assert.equal((await owner("/groups/OLIVA-FAMILY/secret-santa")).status, 200);
}));

test("late joiners have no assignment, and leaving or unpublishing invalidates a draw", async () => setup(async client => {
  const { owner, maya, june, outsider } = await family(client);
  const path = "/groups/oliva-family/secret-santa";
  assert.equal((await owner(path, "PUT", { title: "Exchange" })).status, 200);
  const draw = await owner(path + "/draw", "POST");
  assert.equal(draw.status, 200);
  assert.equal((await outsider("/groups/oliva-family/join", "POST", { firstName: "Late", lastName: "Joiner" })).status, 200);
  const late = await outsider(path);
  assert.equal(late.body.santa.isMember, true);
  assert.equal(late.body.santa.status, "drawn");
  assert.equal(late.body.santa.myRecipient, null);
  assert.equal(late.body.santa.participantCount, 4);
  assert.equal((await maya("/me", "PATCH", { published: false })).status, 200);
  assert.equal((await owner(path)).body.santa.status, "needs-reset");
  assert.equal((await maya(path)).body.santa.myRecipient, null);
  assert.equal((await june(path)).body.santa.myRecipient, null);
  assert.equal((await maya("/me", "PATCH", { published: true })).status, 200);
  assert.deepEqual((await owner(path)).body.santa.myRecipient, draw.body.santa.myRecipient);
  assert.equal((await maya("/me/groups/oliva-family/membership", "DELETE")).status, 200);
  assert.equal((await maya(path)).body.santa.isMember, false);
  assert.equal((await maya(path)).body.santa.myRecipient, null);
  const invalid = await owner(path);
  assert.equal(invalid.body.santa.status, "needs-reset");
  assert.equal(invalid.body.santa.myRecipient, null);
  assert.equal((await owner(path + "/reset", "POST")).body.santa.status, "draft");
  assert.equal((await owner(path + "/draw", "POST")).body.santa.participantCount, 4);
}));

test("deleting a participant cannot leave a partially drawn exchange visible", async () => setup(async (client, db) => {
  const { owner, maya } = await family(client);
  const path = "/groups/oliva-family/secret-santa";
  assert.equal((await owner(path, "PUT", { title: "Exchange" })).status, 200);
  assert.equal((await owner(path + "/draw", "POST")).status, 200);
  assert.equal((await maya("/me", "DELETE", { confirm: "DELETE" })).status, 200);
  assert.ok(db.prepare("SELECT COUNT(*) AS count FROM secret_santa_assignments").get().count < 4);
  const view = (await owner(path)).body.santa;
  assert.equal(view.status, "needs-reset");
  assert.equal(view.myRecipient, null);
}));

test("drawSanta handles densely constrained and impossible groups", () => {
  const ids = Array.from({ length: 10 }, (_, i) => String(i));
  const pairsWithin = members => members.flatMap((a, index) => members.slice(index + 1).map(b => [a, b]));
  const impossible = pairsWithin(ids.slice(0, 6));
  assert.equal(drawSanta(ids, impossible), null, "six people cannot all draw from four remaining people");
  const possible = [...pairsWithin(ids.slice(0, 5)), ...pairsWithin(ids.slice(5))];
  for (let i = 0; i < 30; i++) {
    const draw = drawSanta(ids, possible);
    assert.deepEqual(Object.values(draw).sort(), ids);
    assert.ok(ids.slice(0, 5).every(id => ids.slice(5).includes(draw[id])));
    assert.ok(ids.slice(5).every(id => ids.slice(0, 5).includes(draw[id])));
  }
});
