"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");

const ROOT = __dirname;
const STATIC_FILES = new Map([
  ["/", ["index.html", "text/html; charset=utf-8"]],
  ["/index.html", ["index.html", "text/html; charset=utf-8"]],
  ["/style.css", ["style.css", "text/css; charset=utf-8"]],
  ["/game.js", ["game.js", "text/javascript; charset=utf-8"]]
]);
const SUITS = ["♣", "♦", "♥", "♠"];
const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
const ROOM_CODE_CHARS = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const rooms = new Map();

function gameError(message, statusCode = 400) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function makePlayer(name, isHost = false) {
  return {
    id: crypto.randomUUID(),
    token: crypto.randomBytes(24).toString("hex"),
    name: normalizeName(name),
    isHost,
    hand: [],
    score: 0
  };
}

function normalizeName(name) {
  if (typeof name !== "string") throw gameError("Enter a player name.");
  const cleanName = name.trim().replace(/\s+/g, " ").slice(0, 20);
  if (!cleanName) throw gameError("Enter a player name.");
  return cleanName;
}

function makeRoomCode() {
  let code;
  do {
    code = Array.from({ length: 6 }, () => ROOM_CODE_CHARS[crypto.randomInt(ROOM_CODE_CHARS.length)]).join("");
  } while (rooms.has(code));
  return code;
}

function createRoom(name, maxPlayers, rules) {
  if (rooms.size >= 100) throw gameError("The server is full. Try again later.", 503);
  if (!Number.isInteger(maxPlayers) || maxPlayers < 2 || maxPlayers > 6) {
    throw gameError("Choose between 2 and 6 players.");
  }
  if (!rules || ![2, 3].includes(rules.sequenceMinimum)) {
    throw gameError("Invalid sequence rule.");
  }
  const host = makePlayer(name, true);
  const room = {
    code: makeRoomCode(),
    maxPlayers,
    rules: {
      sequenceMinimum: rules.sequenceMinimum,
      aceAfterKing: Boolean(rules.aceAfterKing),
      autoShow: Boolean(rules.autoShow)
    },
    players: [host],
    subscribers: new Map(),
    phase: "waiting",
    round: 0,
    drawPile: [],
    discardPile: [],
    currentPlayerId: null,
    awaitingDraw: false,
    pendingDiscardCardId: null,
    summary: null,
    activity: [`${host.name} created the room.`],
    touchedAt: Date.now()
  };
  rooms.set(room.code, room);
  return { room, player: host };
}

function addPlayer(room, name) {
  if (room.phase !== "waiting") throw gameError("This game has already started.");
  if (room.players.length >= room.maxPlayers) throw gameError("This room is full.");
  const player = makePlayer(name);
  room.players.push(player);
  addActivity(room, `${player.name} joined the room.`);
  room.touchedAt = Date.now();
  return player;
}

function addActivity(room, message) {
  room.activity.unshift(message);
  room.activity.length = Math.min(room.activity.length, 12);
}

function makeDeck(deckCount) {
  const cards = [];
  for (let deck = 0; deck < deckCount; deck++) {
    for (const suit of SUITS) {
      for (const rank of RANKS) {
        cards.push({ id: `${deck}-${suit}-${rank}`, rank, suit });
      }
    }
  }
  return cards;
}

function shuffle(cards) {
  for (let index = cards.length - 1; index > 0; index--) {
    const swap = crypto.randomInt(index + 1);
    [cards[index], cards[swap]] = [cards[swap], cards[index]];
  }
  return cards;
}

function beginRound(room) {
  const deckCount = room.players.length >= 5 ? 2 : 1;
  const deck = shuffle(makeDeck(deckCount));
  room.players.forEach(player => {
    player.hand = deck.splice(0, 5);
  });
  room.drawPile = deck;
  room.discardPile = [room.drawPile.pop()];
  room.round++;
  room.phase = "playing";
  room.currentPlayerId = room.players[0].id;
  room.awaitingDraw = false;
  room.pendingDiscardCardId = null;
  room.summary = null;
  addActivity(room, `Round ${room.round} started. ${room.players[0].name} has the first turn.`);
}

function startGame(room, playerId) {
  if (room.phase !== "waiting") throw gameError("This room has already started.");
  if (room.players[0].id !== playerId) throw gameError("Only the host can start the game.", 403);
  if (room.players.length < 2) throw gameError("At least two players must join before starting.");
  beginRound(room);
  room.touchedAt = Date.now();
}

function sequencePositions(cards, aceAfterKing) {
  const aceHigh = aceAfterKing && cards.some(card => card.rank === "A") &&
    cards.some(card => ["J", "Q", "K"].includes(card.rank));
  return cards.map(card => card.rank === "A" && aceHigh ? RANKS.length : RANKS.indexOf(card.rank));
}

function classifyCards(cards, rules) {
  if (!cards.length) throw gameError("Select at least one card.");
  if (cards.length > 1 && cards.every(card => card.rank === cards[0].rank)) {
    return { type: "matching", rank: cards[0].rank };
  }
  if (cards.length === 1) return { type: "single" };
  if (cards.some(card => card.suit !== cards[0].suit)) {
    throw gameError("Those cards are not a matching rank or a same-suit sequence.");
  }
  const positions = sequencePositions(cards, rules.aceAfterKing);
  const sorted = [...positions].sort((a, b) => a - b);
  const isConsecutive = sorted.every((position, index) => index === 0 || position === sorted[index - 1] + 1);
  if (!isConsecutive || cards.length < rules.sequenceMinimum) {
    throw gameError("Those cards are not a matching rank or a valid sequence.");
  }
  const ascending = positions.every((position, index) => index === 0 || position > positions[index - 1]);
  const descending = positions.every((position, index) => index === 0 || position < positions[index - 1]);
  if (!ascending && !descending) {
    throw gameError("Click sequence cards in ascending or descending order; the last card becomes the top discard.");
  }
  return { type: "sequence", low: cards[positions.indexOf(sorted[0])].rank, high: cards[positions.indexOf(sorted[sorted.length - 1])].rank };
}

function matchesTop(cards, play, top) {
  if (!top) return false;
  if (play.type === "single" || play.type === "matching") return cards.some(card => card.rank === top.rank);
  return play.low === top.rank || play.high === top.rank;
}

function cardPoints(card) {
  if (card.rank === "J") return 0;
  if (card.rank === "A") return 1;
  if (["Q", "K"].includes(card.rank)) return 10;
  return Number(card.rank);
}

function handValue(hand) {
  return hand.reduce((total, card) => total + cardPoints(card), 0);
}

function refillDeck(room) {
  if (room.drawPile.length) return true;
  if (room.discardPile.length <= 1) return false;
  const top = room.discardPile.pop();
  room.drawPile = shuffle(room.discardPile.splice(0));
  room.discardPile = [top];
  addActivity(room, "The discard pile was reshuffled into the draw pile.");
  return room.drawPile.length > 0;
}

function drawCard(room, player, source = "deck") {
  let card;
  if (source === "discard") {
    if (!room.awaitingDraw || !room.pendingDiscardCardId) {
      throw gameError("Play a card first; then you can take the previous discard.");
    }
    const discardIndex = room.discardPile.findIndex(item => item.id === room.pendingDiscardCardId);
    if (discardIndex < 0) throw gameError("The previous top discard is no longer available.");
    [card] = room.discardPile.splice(discardIndex, 1);
  } else if (source === "deck") {
    if (!refillDeck(room)) throw gameError("There are no cards left to draw.");
    card = room.drawPile.pop();
  } else {
    throw gameError("Choose either the deck or discard pile.");
  }
  player.hand.push(card);
  addActivity(room, source === "discard"
    ? `${player.name} took the previous top discard.`
    : `${player.name} drew a card.`);
}

function nextTurn(room) {
  const index = room.players.findIndex(player => player.id === room.currentPlayerId);
  room.currentPlayerId = room.players[(index + 1) % room.players.length].id;
  room.awaitingDraw = false;
  room.pendingDiscardCardId = null;
}

function finishPlay(room, player, cards, matches, previousTopId) {
  const selectedIds = new Set(cards.map(card => card.id));
  player.hand = player.hand.filter(card => !selectedIds.has(card.id));
  room.discardPile.push(...cards);
  addActivity(room, `${player.name} played ${cards.map(card => `${card.rank}${card.suit}`).join(", ")}${matches ? "." : " and must draw one card to finish the turn."}`);
  if (!matches) {
    room.awaitingDraw = true;
    room.pendingDiscardCardId = previousTopId || null;
    return;
  }
  room.awaitingDraw = false;
  room.pendingDiscardCardId = null;
  if (player.hand.length === 0 && room.rules.autoShow) {
    resolveShow(room, player, true);
    return;
  }
  nextTurn(room);
}

function resolveShow(room, shower, automatic = false) {
  const values = room.players.map(player => handValue(player.hand));
  const showerIndex = room.players.indexOf(shower);
  const showerValue = values[showerIndex];
  const successful = values.every((value, index) => index === showerIndex || showerValue < value);
  const roundScores = values.map((value, index) =>
    index === showerIndex ? (successful ? 0 : showerValue + 20) : value);
  room.players.forEach((player, index) => { player.score += roundScores[index]; });
  room.summary = {
    showerId: shower.id,
    successful,
    automatic,
    rows: room.players.map((player, index) => ({
      playerId: player.id,
      name: player.name,
      hand: player.hand.map(card => ({ ...card })),
      value: values[index],
      penalty: index === showerIndex && !successful ? 20 : 0,
      roundScore: roundScores[index],
      total: player.score
    }))
  };
  const eliminated = room.players.find(player => player.score >= 150) || null;
  room.phase = eliminated ? "gameOver" : "roundEnd";
  room.awaitingDraw = false;
  room.pendingDiscardCardId = null;
  const result = successful ? "called it right" : "showed too soon";
  addActivity(room, `${shower.name} ${result}. Round scores are in.`);
  if (eliminated) addActivity(room, `${eliminated.name} reached 150 points and is out.`);
}

function performAction(room, playerId, action) {
  const player = room.players.find(candidate => candidate.id === playerId);
  if (!player) throw gameError("You are no longer in this room.", 403);
  room.touchedAt = Date.now();

  if (action.type === "start") return startGame(room, playerId);
  if (action.type === "nextRound") {
    if (playerId !== room.players[0].id) throw gameError("Only the host can start the next round.", 403);
    if (room.phase !== "roundEnd") throw gameError("The next round is not available.");
    beginRound(room);
    return;
  }
  if (room.phase !== "playing") throw gameError("The game is not currently accepting turns.");
  if (room.currentPlayerId !== playerId) throw gameError("It is not your turn.", 403);

  if (action.type === "draw") {
    if (!room.awaitingDraw) throw gameError("Play a card first; then draw to finish your turn.");
    drawCard(room, player, action.source || "deck");
    nextTurn(room);
    return;
  }
  if (action.type === "show") {
    if (room.awaitingDraw) throw gameError("Draw a card to finish your turn before showing.");
    resolveShow(room, player);
    return;
  }
  if (action.type !== "play") throw gameError("Unknown game action.");
  if (room.awaitingDraw) throw gameError("Choose a draw source to finish your turn first.");
  if (!Array.isArray(action.cardIds) || action.cardIds.length < 1 || action.cardIds.length > player.hand.length) {
    throw gameError("Select one or more cards from your hand.");
  }
  if (new Set(action.cardIds).size !== action.cardIds.length) throw gameError("A card can only be selected once.");
  const cards = action.cardIds.map(id => player.hand.find(card => card.id === id));
  if (cards.some(card => !card)) throw gameError("Your selection contains a card that is not in your hand.", 403);
  const play = classifyCards(cards, room.rules);
  const top = room.discardPile[room.discardPile.length - 1];
  const matches = matchesTop(cards, play, top);
  finishPlay(room, player, cards, matches, top && top.id);
}

function isAuthorized(player, token) {
  if (typeof token !== "string" || token.length !== player.token.length) return false;
  return crypto.timingSafeEqual(Buffer.from(player.token), Buffer.from(token));
}

function findAuthorizedPlayer(room, playerId, token) {
  const player = room.players.find(candidate => candidate.id === playerId);
  if (!player || !isAuthorized(player, token)) throw gameError("Room session expired. Join the room again.", 403);
  return player;
}

function projectRoom(room, viewerId) {
  return {
    code: room.code,
    phase: room.phase,
    round: room.round,
    maxPlayers: room.maxPlayers,
    hostId: room.players[0] ? room.players[0].id : null,
    currentPlayerId: room.currentPlayerId,
    awaitingDraw: room.awaitingDraw && room.currentPlayerId === viewerId,
    drawCount: room.drawPile.length,
    canDrawFromDeck: room.awaitingDraw && (room.drawPile.length > 0 || room.discardPile.length > 1),
    canTakeDiscard: room.awaitingDraw && Boolean(room.pendingDiscardCardId) &&
      room.discardPile.some(card => card.id === room.pendingDiscardCardId),
    topCard: room.discardPile[room.discardPile.length - 1] || null,
    rules: { ...room.rules },
    players: room.players.map(player => ({
      id: player.id,
      name: player.name,
      score: player.score,
      isHost: player.id === (room.players[0] && room.players[0].id),
      online: (room.subscribers.get(player.id) || new Set()).size > 0,
      cardCount: player.hand.length,
      hand: player.id === viewerId ? player.hand.map(card => ({ ...card })) : null
    })),
    summary: room.summary,
    activity: [...room.activity]
  };
}

function sendJson(response, statusCode, data) {
  response.writeHead(statusCode, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff"
  });
  response.end(JSON.stringify(data));
}

async function readJson(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 16384) throw gameError("Request body is too large.", 413);
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  } catch {
    throw gameError("Request must contain valid JSON.");
  }
}

function getRoom(code) {
  const room = rooms.get(String(code).toUpperCase());
  if (!room) throw gameError("Room not found. Check the code and try again.", 404);
  return room;
}

function subscribe(response, room, playerId) {
  response.writeHead(200, {
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-cache, no-transform",
    connection: "keep-alive",
    "x-accel-buffering": "no"
  });
  response.flushHeaders();
  if (!room.subscribers.has(playerId)) room.subscribers.set(playerId, new Set());
  const clients = room.subscribers.get(playerId);
  clients.add(response);
  response.write(`data: ${JSON.stringify(projectRoom(room, playerId))}\n\n`);
  const heartbeat = setInterval(() => {
    if (!response.destroyed) response.write(": keep-alive\n\n");
  }, 20000);
  heartbeat.unref();
  response.on("close", () => {
    clearInterval(heartbeat);
    clients.delete(response);
    if (!clients.size) room.subscribers.delete(playerId);
    if (rooms.has(room.code)) publish(room);
  });
  publish(room);
}

function publish(room) {
  for (const [playerId, clients] of room.subscribers) {
    const data = `data: ${JSON.stringify(projectRoom(room, playerId))}\n\n`;
    for (const response of clients) {
      if (!response.destroyed && response.writable) response.write(data);
    }
  }
}

function leaveRoom(room, playerId) {
  const index = room.players.findIndex(player => player.id === playerId);
  if (index < 0) throw gameError("You are no longer in this room.", 403);
  const wasCurrentTurn = room.currentPlayerId === playerId;
  const clients = room.subscribers.get(playerId);
  room.subscribers.delete(playerId);
  if (clients) clients.forEach(response => response.end());
  room.players.splice(index, 1);
  if (!room.players.length) {
    rooms.delete(room.code);
    return { left: true, closed: true };
  }
  if (wasCurrentTurn && room.phase === "playing") {
    room.currentPlayerId = room.players[index % room.players.length].id;
    room.awaitingDraw = false;
    room.pendingDiscardCardId = null;
  }
  addActivity(room, "A player left the room.");
  room.touchedAt = Date.now();
  publish(room);
  return { left: true, room: projectRoom(room, room.players[0].id) };
}

async function handleRequest(request, response) {
  const url = new URL(request.url, "http://localhost");
  const staticFile = STATIC_FILES.get(url.pathname);
  if (request.method === "GET" && staticFile) {
    const [fileName, contentType] = staticFile;
    const content = fs.readFileSync(path.join(ROOT, fileName));
    response.writeHead(200, {
      "content-type": contentType,
      "cache-control": "no-cache",
      "x-content-type-options": "nosniff"
    });
    response.end(content);
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/rooms") {
    const body = await readJson(request);
    const created = createRoom(body.name, Number(body.maxPlayers), body.rules);
    sendJson(response, 201, {
      playerId: created.player.id,
      token: created.player.token,
      room: projectRoom(created.room, created.player.id)
    });
    return;
  }

  const eventsMatch = url.pathname.match(/^\/api\/rooms\/([A-Z0-9]+)\/events$/i);
  if (request.method === "GET" && eventsMatch) {
    const room = getRoom(eventsMatch[1]);
    const playerId = url.searchParams.get("playerId");
    const token = url.searchParams.get("token");
    findAuthorizedPlayer(room, playerId, token);
    room.touchedAt = Date.now();
    subscribe(response, room, playerId);
    return;
  }

  const roomMatch = url.pathname.match(/^\/api\/rooms\/([A-Z0-9]+)\/(join|reconnect|action|leave)$/i);
  if (request.method === "POST" && roomMatch) {
    const room = getRoom(roomMatch[1]);
    const endpoint = roomMatch[2].toLowerCase();
    const body = await readJson(request);
    if (endpoint === "join") {
      const player = addPlayer(room, body.name);
      publish(room);
      sendJson(response, 201, {
        playerId: player.id,
        token: player.token,
        room: projectRoom(room, player.id)
      });
      return;
    }
    const player = findAuthorizedPlayer(room, body.playerId, body.token);
    if (endpoint === "reconnect") {
      room.touchedAt = Date.now();
      sendJson(response, 200, { room: projectRoom(room, player.id) });
      return;
    }
    if (endpoint === "leave") {
      const result = leaveRoom(room, player.id);
      sendJson(response, 200, result);
      return;
    }
    performAction(room, player.id, body.action || {});
    publish(room);
    sendJson(response, 200, { room: projectRoom(room, player.id) });
    return;
  }

  sendJson(response, 404, { error: "Not found." });
}

const server = http.createServer((request, response) => {
  handleRequest(request, response).catch(error => {
    const statusCode = Number.isInteger(error.statusCode) ? error.statusCode : 500;
    if (statusCode === 500) console.error("Request failed:", error);
    if (!response.headersSent) sendJson(response, statusCode, { error: error.message || "Server error." });
    else response.end();
  });
});

const cleanupTimer = setInterval(() => {
  const inactiveBefore = Date.now() - 4 * 60 * 60 * 1000;
  for (const [code, room] of rooms) {
    const hasConnectedPlayers = [...room.subscribers.values()].some(clients => clients.size > 0);
    if (!hasConnectedPlayers && room.touchedAt < inactiveBefore) rooms.delete(code);
  }
}, 60 * 1000);
cleanupTimer.unref();

if (require.main === module) {
  const port = Number(process.env.PORT || 3000);
  const host = process.env.HOST || "0.0.0.0";
  server.listen(port, host, () => {
    console.log(`Least Count server listening on http://localhost:${port}`);
    console.log("For other devices on your Wi-Fi, use this computer's LAN IP and the same port.");
  });
}

module.exports = {
  server, rooms, createRoom, addPlayer, beginRound, startGame, performAction,
  projectRoom, classifyCards, handValue, resolveShow, leaveRoom
};
