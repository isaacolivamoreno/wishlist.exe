import { test } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../app.mjs";
import { openStore } from "../store.mjs";

const group = "/groups/holiday-party";
const path = group + "/white-elephant";
const defaultDetails = { title: "Holiday White Elephant", budget: 25, stealLimit: 2, finalExchange: true };

async function setup(run) {
  const db = openStore(":memory:");
  const app = createApp({ db, serveDist: false, limits: false });
  const server = await new Promise(resolve => { const instance = app.listen(0, "127.0.0.1", () => resolve(instance)); });
  const base = `http://127.0.0.1:${server.address().port}/api`;
  function client() {
    const cookies = new Map();
    return async (route, method = "GET", body) => {
      const response = await fetch(base + route, {
        method,
        headers: { Origin: "http://localhost:5173", Cookie: [...cookies].map(([key, value]) => `${key}=${value}`).join("; "), ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      for (const header of response.headers.getSetCookie()) {
        const entry = header.split(";")[0];
        cookies.set(entry.slice(0, entry.indexOf("=")), entry.slice(entry.indexOf("=") + 1));
      }
      return { status: response.status, body: await response.json() };
    };
  }
  const host = client(), alex = client(), outsider = client();
  try {
    assert.equal((await host("/groups", "POST", { name: "Holiday Party", firstName: "Irene", lastName: "Park" })).status, 201);
    assert.equal((await alex(group + "/join", "POST", { firstName: "Alex", lastName: "Chen" })).status, 200);
    await run({ host, alex, outsider, db });
  } finally {
    await new Promise(resolve => server.close(resolve));
    db.close();
  }
}

async function createGame(host, guests = [], rules = {}) {
  const { game } = (await host(path)).body;
  const players = [...game.eligible.map(({ accountId }) => ({ accountId })), ...guests.map(name => ({ name }))];
  const response = await host(path, "PUT", { ...defaultDetails, ...rules, version: game.version, players });
  assert.equal(response.status, 200, JSON.stringify(response.body));
  return response.body.game;
}

async function change(client, game, action, details = {}) {
  const response = await client(path + "/" + action, "POST", { ...details, version: game.version });
  assert.equal(response.status, 200, JSON.stringify(response.body));
  return response.body.game;
}

const holder = (game, gift) => game.gifts.find(item => item.name === gift)?.holderId;
const giftId = (game, gift) => game.gifts.find(item => item.name === gift)?.id;

test("white elephant setup is organizer-only, supports guests and draws unique public numbers", async () => setup(async ({ host, alex, outsider }) => {
  const blank = (await outsider(path)).body.game;
  assert.equal(blank.phase, "none");
  assert.deepEqual(blank.eligible, []);
  const details = (await host(path)).body.game;
  const players = details.eligible.map(({ accountId }) => ({ accountId }));
  assert.equal((await outsider(path, "PUT", { ...defaultDetails, version: null, players })).status, 401);
  assert.equal((await alex(path, "PUT", { ...defaultDetails, version: null, players })).status, 403);
  assert.equal((await host(path, "PUT", { ...defaultDetails, budget: true, version: null, players })).status, 400);
  assert.equal((await host(path, "PUT", { ...defaultDetails, stealLimit: 0, version: null, players })).status, 400);
  assert.equal((await host(path, "PUT", { ...defaultDetails, version: null, players: [...players, { name: "Alex Chen" }] })).status, 400);
  let game = await createGame(host, ["Sam", "Jordan", "Morgan"]);
  assert.equal(game.phase, "setup");
  assert.equal(game.players.length, 5);
  const setupVersion = game.version;
  game = await change(host, game, "draw");
  assert.equal(game.phase, "drawn");
  assert.deepEqual(game.players.map(player => player.number).sort((a, b) => a - b), [1, 2, 3, 4, 5]);
  assert.equal(new Set(game.order).size, 5);
  assert.equal((await host(path + "/draw", "POST", { version: setupVersion })).status, 409);
  assert.equal((await host(path, "PUT", { ...defaultDetails, version: game.version, players })).status, 409);
  const publicView = (await outsider(path)).body.game;
  assert.deepEqual(publicView.order, game.order);
  assert.equal(publicView.myPlayerId, null);
  assert.equal(publicView.canPlay, false);
  assert.ok(publicView.players.every(player => !Object.hasOwn(player, "accountId")));
  const member = (await alex(path)).body.game;
  assert.equal(member.players.find(player => player.id === member.myPlayerId).name, "Alex Chen");
  assert.equal((await alex(path + "/start", "POST", { version: game.version })).status, 403);
  game = await change(host, game, "start");
  assert.equal(game.currentPlayerId, game.order[0]);
}));

test("white elephant tracks steal chains, locks gifts and completes a final exchange", async () => setup(async ({ host, outsider }) => {
  let game = await createGame(host, ["Sam", "Jordan", "Morgan"]);
  game = await change(host, game, "draw");
  const [first, second, third, fourth, fifth] = game.order;
  game = await change(host, game, "start");
  game = await change(host, game, "move", { action: "open", name: "Mug" });
  assert.equal(holder(game, "Mug"), first);
  assert.equal(game.currentPlayerId, second);
  game = await change(host, game, "move", { action: "steal", giftId: giftId(game, "Mug") });
  assert.equal(holder(game, "Mug"), second);
  assert.equal(game.currentPlayerId, first);
  assert.equal(game.turnIndex, 1);
  assert.equal((await host(path + "/move", "POST", { version: game.version, action: "steal", giftId: giftId(game, "Mug") })).status, 409);
  game = await change(host, game, "move", { action: "open", name: "Candle" });
  assert.equal(game.currentPlayerId, third);
  game = await change(host, game, "move", { action: "steal", giftId: giftId(game, "Mug") });
  assert.equal(game.gifts.find(gift => gift.name === "Mug").steals, 2);
  assert.equal(game.currentPlayerId, second);
  assert.equal(holder(game, "Mug"), third);
  game = await change(host, game, "move", { action: "steal", giftId: giftId(game, "Candle") });
  assert.equal(game.currentPlayerId, first);
  assert.equal((await host(path + "/move", "POST", { version: game.version, action: "steal", giftId: giftId(game, "Mug") })).status, 409);
  game = await change(host, game, "move", { action: "open", name: "Socks" });
  assert.equal(game.currentPlayerId, fourth);
  game = await change(host, game, "move", { action: "open", name: "Puzzle" });
  assert.equal(game.currentPlayerId, fifth);
  game = await change(host, game, "move", { action: "open", name: "Tea" });
  assert.equal(game.phase, "final");
  assert.equal(game.currentPlayerId, first);
  assert.equal(game.remaining, 0);
  assert.equal((await host(path + "/move", "POST", { version: game.version, action: "swap", giftId: giftId(game, "Mug") })).status, 409);
  game = await change(host, game, "move", { action: "swap", giftId: giftId(game, "Puzzle") });
  assert.equal(game.phase, "complete");
  assert.equal(game.currentPlayerId, null);
  assert.equal(holder(game, "Puzzle"), first);
  assert.equal(holder(game, "Socks"), fourth);
  assert.equal(new Set(game.gifts.map(gift => gift.holderId)).size, 5);
  assert.deepEqual((await outsider(path)).body.game.gifts, game.gifts);
  game = await change(host, game, "undo");
  assert.equal(game.phase, "final");
  assert.equal(holder(game, "Puzzle"), fourth);
  game = await change(host, game, "move", { action: "keep" });
  assert.equal(game.phase, "complete");
}));

test("white elephant enforces turn ownership and rejects duplicate or stale moves", async () => setup(async ({ host, alex, outsider }) => {
  let game = await createGame(host, ["Guest"]);
  game = await change(host, game, "draw");
  game = await change(host, game, "start");
  const alexPlayer = game.players.find(player => player.name === "Alex Chen");
  assert.equal((await outsider(path + "/move", "POST", { version: game.version, action: "open" })).status, 401);
  while (game.currentPlayerId !== alexPlayer.id) {
    assert.equal((await alex(path + "/move", "POST", { version: game.version, action: "open" })).status, 403);
    game = await change(host, game, "move", { action: "open" });
  }
  assert.equal((await alex(path)).body.game.canPlay, true);
  const version = game.version;
  const body = { version, action: "open", name: "Alex's gift" };
  const responses = await Promise.all([alex(path + "/move", "POST", body), alex(path + "/move", "POST", body)]);
  assert.deepEqual(responses.map(response => response.status).sort(), [200, 409]);
  game = (await host(path)).body.game;
  assert.equal(game.gifts.filter(gift => gift.name === "Alex's gift").length, 1);
  game = await change(host, game, "undo");
  assert.equal(game.currentPlayerId, alexPlayer.id);
  assert.equal(game.gifts.some(gift => gift.name === "Alex's gift"), false);
  assert.equal((await alex("/me/groups/holiday-party/membership", "DELETE")).status, 200);
  assert.equal((await alex(path + "/move", "POST", { version: game.version, action: "open" })).status, 403);
  game = await change(host, game, "move", { action: "open" });
  assert.equal(game.gifts.some(gift => gift.holderId === alexPlayer.id), true);
  game = await change(host, game, "reset");
  assert.equal(game.phase, "setup");
  assert.deepEqual(game.order, []);
  assert.deepEqual(game.gifts, []);
  assert.equal(game.players.length, 3);
  assert.equal(game.canUndo, false);
  const removed = await host(path, "DELETE", { version: game.version });
  assert.equal(removed.status, 200);
  assert.equal(removed.body.game.phase, "none");
  assert.equal((await outsider(path)).body.game.phase, "none");
}));

test("white elephant skips the final exchange when disabled or when gifts are locked", async () => setup(async ({ host }) => {
  let game = await createGame(host, [], { stealLimit: 1, finalExchange: true });
  game = await change(host, game, "draw");
  game = await change(host, game, "start");
  game = await change(host, game, "move", { action: "open", name: "Mug" });
  game = await change(host, game, "move", { action: "steal", giftId: giftId(game, "Mug") });
  game = await change(host, game, "move", { action: "open", name: "Book" });
  assert.equal(game.phase, "complete");
  assert.equal(game.gifts[0].steals, 1);
  game = await change(host, game, "reset");
  game = await createGame(host, [], { finalExchange: false });
  game = await change(host, game, "draw");
  game = await change(host, game, "start");
  game = await change(host, game, "move", { action: "open" });
  assert.equal(game.phase, "playing");
  game = await change(host, game, "move", { action: "open" });
  assert.equal(game.phase, "complete");
}));
