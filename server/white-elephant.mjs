import { randomInt, randomUUID } from "node:crypto";
import { groupHandle } from "./groups.mjs";
import { transaction } from "./store.mjs";
import { HttpError, object, text } from "./validation.mjs";

const defaultRules = { title: "White Elephant", budget: null, stealLimit: 2, finalExchange: true };

function freshGame(rules) {
  return { ...rules, phase: "setup", order: [], turnIndex: 0, currentPlayerId: null, blockedGiftId: null, gifts: [], lastMove: "" };
}

function rulesOf(game) {
  const { title, budget, stealLimit, finalExchange } = game;
  return { title, budget, stealLimit, finalExchange };
}

function validateRules(body) {
  const title = text(body.title, 60, "Game title", true);
  const budget = body.budget ?? null;
  if (budget !== null && (typeof budget !== "number" || !Number.isFinite(budget) || budget < 0 || budget > 1000000)) {
    throw new HttpError(400, "Enter a valid gift budget.");
  }
  if (!Number.isInteger(body.stealLimit) || body.stealLimit < 1 || body.stealLimit > 10) throw new HttpError(400, "Choose a stealing limit between 1 and 10.");
  if (typeof body.finalExchange !== "boolean") throw new HttpError(400, "Choose whether player #1 gets a final exchange.");
  return { title, budget, stealLimit: body.stealLimit, finalExchange: body.finalExchange };
}

function shuffled(ids) {
  const order = [...ids];
  for (let i = order.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

function exchangeTargets(game) {
  const firstGift = game.gifts.find(gift => gift.holderId === game.order[0]);
  if (!firstGift || firstGift.steals >= game.stealLimit) return [];
  return game.gifts.filter(gift => gift.id !== firstGift.id && gift.steals < game.stealLimit).map(gift => gift.id);
}

function availableGifts(game) {
  if (game.phase === "final") return exchangeTargets(game);
  if (game.phase !== "playing") return [];
  return game.gifts.filter(gift => gift.holderId !== game.currentPlayerId && gift.id !== game.blockedGiftId && gift.steals < game.stealLimit).map(gift => gift.id);
}

function complete(game) {
  game.phase = "complete";
  game.currentPlayerId = null;
  game.blockedGiftId = null;
}

function nextTurn(game) {
  game.blockedGiftId = null;
  game.turnIndex++;
  if (game.turnIndex < game.order.length) {
    game.currentPlayerId = game.order[game.turnIndex];
  } else if (game.finalExchange && exchangeTargets(game).length) {
    game.phase = "final";
    game.currentPlayerId = game.order[0];
  } else {
    complete(game);
  }
}

function play(game, body, players) {
  const player = game.currentPlayerId;
  const name = id => players.find(member => member.id === id)?.name || "A player";
  if (game.phase === "playing" && body.action === "open") {
    if (game.gifts.length >= players.length || game.gifts.some(gift => gift.holderId === player)) throw new HttpError(409, "There is no wrapped gift for this turn.");
    const label = text(body.name, 80, "Gift name") || `Gift ${game.gifts.length + 1}`;
    const gift = { id: randomUUID(), name: label, holderId: player, steals: 0 };
    game.gifts.push(gift);
    game.lastMove = `${name(player)} opened ${gift.name}.`;
    nextTurn(game);
  } else if (game.phase === "playing" && body.action === "steal") {
    if (!availableGifts(game).includes(body.giftId)) throw new HttpError(409, "That gift cannot be stolen right now.");
    const gift = game.gifts.find(item => item.id === body.giftId);
    const previous = gift.holderId;
    gift.holderId = player;
    gift.steals++;
    game.currentPlayerId = previous;
    game.blockedGiftId = gift.id;
    game.lastMove = `${name(player)} stole ${gift.name} from ${name(previous)}. ${name(previous)} goes next.`;
  } else if (game.phase === "final" && body.action === "swap") {
    if (!availableGifts(game).includes(body.giftId)) throw new HttpError(409, "Choose an unlocked gift for the final exchange.");
    const gift = game.gifts.find(item => item.id === body.giftId);
    const firstGift = game.gifts.find(item => item.holderId === player);
    const other = gift.holderId;
    firstGift.holderId = other;
    gift.holderId = player;
    game.lastMove = `${name(player)} exchanged ${firstGift.name} for ${gift.name} with ${name(other)}.`;
    complete(game);
  } else if (game.phase === "final" && body.action === "keep") {
    game.lastMove = `${name(player)} kept their gift. The game is complete.`;
    complete(game);
  } else {
    throw new HttpError(409, "That move is not available right now.");
  }
  return game;
}

export function registerWhiteElephant(app, { db, requireOwner, limiter }) {
  const path = "/api/groups/:handle/white-elephant";
  const gameLimit = limiter(60000, 120, "Too many game changes. Wait a moment and try again.");
  const findGroup = db.prepare("SELECT * FROM groups WHERE handle = ?");
  const findGame = db.prepare("SELECT * FROM white_elephants WHERE group_id = ?");
  const getPlayers = db.prepare("SELECT * FROM white_elephant_players WHERE group_id = ? ORDER BY position");
  const memberExists = db.prepare("SELECT 1 FROM group_members WHERE group_id = ? AND account_id = ?");
  const groupMembers = db.prepare(`
    SELECT group_members.account_id, group_members.first_name, group_members.last_name
    FROM group_members JOIN accounts ON accounts.id = group_members.account_id
    WHERE group_members.group_id = ? AND (accounts.published = 1 OR accounts.id = ?)
    ORDER BY group_members.first_name COLLATE NOCASE, group_members.last_name COLLATE NOCASE
  `);

  function groupFor(req) {
    const group = findGroup.get(groupHandle(req.params.handle));
    if (!group) throw new HttpError(404, "We couldn't find this group.");
    return group;
  }

  function requireOrganizer(req, group) {
    if (group.owner_id !== req.owner.id) throw new HttpError(403, "Only the group organizer can manage this game.");
  }

  function eligibleMembers(group) {
    return groupMembers.all(group.id, group.owner_id).map(member => ({ accountId: member.account_id, name: `${member.first_name} ${member.last_name}` }));
  }

  function publicGame(group, owner) {
    const row = findGame.get(group.id);
    const game = row ? JSON.parse(row.state) : { ...freshGame(defaultRules), phase: "none" };
    const players = row ? getPlayers.all(group.id) : [];
    const canManage = group.owner_id === owner?.id;
    const myPlayer = owner && memberExists.get(group.id, owner.id) ? players.find(player => player.account_id === owner.id) : null;
    return {
      ...game,
      version: row?.version ?? null,
      groupName: group.name,
      players: players.map(({ id, name, account_id }) => ({ id, name, number: game.order.indexOf(id) + 1 || null, ...(canManage ? { accountId: account_id } : {}) })),
      eligible: canManage ? eligibleMembers(group) : [],
      myPlayerId: myPlayer?.id ?? null,
      canManage,
      canPlay: Boolean(game.currentPlayerId && (canManage || myPlayer?.id === game.currentPlayerId)),
      canUndo: Boolean(canManage && row?.previous_state),
      availableGiftIds: availableGifts(game),
      remaining: players.length - game.gifts.length,
    };
  }

  function validatePlayers(group, values) {
    if (!Array.isArray(values) || values.length > 100) throw new HttpError(400, "Choose up to 100 players.");
    const eligible = new Map(eligibleMembers(group).map(member => [member.accountId, member.name]));
    const names = new Set();
    return values.map(value => {
      const input = object(value);
      const accountId = input.accountId ?? null;
      if (accountId !== null && !eligible.has(accountId)) throw new HttpError(400, "Choose players from this group.");
      const name = accountId === null ? text(input.name, 80, "Player name", true) : eligible.get(accountId);
      const key = name.normalize("NFKC").toLocaleLowerCase("en").replace(/\s+/g, " ");
      if (names.has(key)) throw new HttpError(400, "Give each player a unique name or nickname.");
      names.add(key);
      return { id: randomUUID(), accountId, name };
    });
  }

  function checkVersion(row, body) {
    if (body.version !== (row?.version ?? null)) throw new HttpError(409, "The game has changed. Review the latest game and try again.");
  }

  function writeGame(group, game, previous = null) {
    db.prepare("UPDATE white_elephants SET state = ?, version = ?, previous_state = ? WHERE group_id = ?")
      .run(JSON.stringify(game), randomUUID(), previous ? JSON.stringify(previous) : null, group.id);
  }

  app.get(path, (req, res) => res.json({ game: publicGame(groupFor(req), req.owner) }));

  app.put(path, requireOwner, gameLimit, (req, res) => {
    const group = groupFor(req);
    requireOrganizer(req, group);
    const body = object(req.body);
    const rules = validateRules(body);
    const players = validatePlayers(group, body.players);
    transaction(db, () => {
      const row = findGame.get(group.id);
      checkVersion(row, body);
      if (row && JSON.parse(row.state).phase !== "setup") throw new HttpError(409, "Reset the game before editing the setup.");
      db.prepare(`INSERT INTO white_elephants (group_id, state, version) VALUES (?, ?, ?)
        ON CONFLICT(group_id) DO UPDATE SET state = excluded.state, version = excluded.version, previous_state = NULL`)
        .run(group.id, JSON.stringify(freshGame(rules)), randomUUID());
      db.prepare("DELETE FROM white_elephant_players WHERE group_id = ?").run(group.id);
      const insert = db.prepare("INSERT INTO white_elephant_players (id, group_id, account_id, name, position) VALUES (?, ?, ?, ?, ?)");
      players.forEach((player, index) => insert.run(player.id, group.id, player.accountId, player.name, index));
    });
    res.json({ game: publicGame(group, req.owner) });
  });

  function change(req, res, action, organizerOnly = true) {
    const group = groupFor(req);
    const body = object(req.body);
    if (organizerOnly) requireOrganizer(req, group);
    transaction(db, () => {
      const row = findGame.get(group.id);
      if (!row) throw new HttpError(404, "Set up a White Elephant game first.");
      checkVersion(row, body);
      const game = JSON.parse(row.state);
      const players = getPlayers.all(group.id);
      action({ group, row, game, players, body });
    });
    res.json({ game: publicGame(group, req.owner) });
  }

  app.post(path + "/draw", requireOwner, gameLimit, (req, res) => change(req, res, ({ group, game, players }) => {
    if (game.phase !== "setup" || players.length < 2) throw new HttpError(409, "Set up at least two players before drawing numbers.");
    game.order = shuffled(players.map(player => player.id));
    game.phase = "drawn";
    game.lastMove = "Numbers drawn. Each player has a unique turn.";
    writeGame(group, game);
  }));

  app.post(path + "/start", requireOwner, gameLimit, (req, res) => change(req, res, ({ group, game }) => {
    if (game.phase !== "drawn") throw new HttpError(409, "Draw numbers before starting the game.");
    game.phase = "playing";
    game.currentPlayerId = game.order[0];
    game.lastMove = "Player #1 opens the first gift.";
    writeGame(group, game);
  }));

  app.post(path + "/move", requireOwner, gameLimit, (req, res) => change(req, res, ({ group, game, players, body }) => {
    const current = players.find(player => player.id === game.currentPlayerId);
    if (group.owner_id !== req.owner.id && (!current || current.account_id !== req.owner.id || !memberExists.get(group.id, req.owner.id))) {
      throw new HttpError(403, "Only the current player or organizer can take this turn.");
    }
    const previous = structuredClone(game);
    writeGame(group, play(game, body, players), previous);
  }, false));

  app.post(path + "/undo", requireOwner, gameLimit, (req, res) => change(req, res, ({ group, row }) => {
    if (!row.previous_state) throw new HttpError(409, "There is no move to undo.");
    writeGame(group, JSON.parse(row.previous_state));
  }));

  app.post(path + "/reset", requireOwner, gameLimit, (req, res) => change(req, res, ({ group, game }) => {
    writeGame(group, freshGame(rulesOf(game)));
  }));

  app.delete(path, requireOwner, gameLimit, (req, res) => change(req, res, ({ group, game }) => {
    if (game.phase !== "setup") throw new HttpError(409, "Reset the game before removing it.");
    db.prepare("DELETE FROM white_elephants WHERE group_id = ?").run(group.id);
  }));
}
