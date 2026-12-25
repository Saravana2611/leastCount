"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const {
  addPlayer, createRoom, performAction, projectRoom, startGame
} = require("./server");

function card(rank, suit = "♥") {
  return { id: `test-${rank}-${suit}`, rank, suit };
}

function makeTwoPlayerRoom(rules = {}) {
  const created = createRoom("Host", 2, {
    sequenceMinimum: 3,
    aceAfterKing: false,
    autoShow: true,
    ...rules
  });
  const guest = addPlayer(created.room, "Guest");
  startGame(created.room, created.player.id);
  return { ...created, guest };
}

test("room start deals five cards and hides other players' hands", () => {
  const { room, player, guest } = makeTwoPlayerRoom();
  assert.equal(room.phase, "playing");
  assert.equal(player.hand.length, 5);
  assert.equal(guest.hand.length, 5);
  const projection = projectRoom(room, player.id);
  assert.equal(projection.players.find(item => item.id === player.id).hand.length, 5);
  assert.equal(projection.players.find(item => item.id === guest.id).hand, null);
});

test("five-player rooms use two decks", () => {
  const created = createRoom("Host", 5, { sequenceMinimum: 3 });
  for (const name of ["Guest 1", "Guest 2", "Guest 3", "Guest 4"]) addPlayer(created.room, name);
  startGame(created.room, created.player.id);
  assert.equal(created.room.players.every(player => player.hand.length === 5), true);
  assert.equal(created.room.drawPile.length, 78);
});

test("playing multiple matching cards puts the last selected card on top", () => {
  const { room, player, guest } = makeTwoPlayerRoom();
  const sevens = [card("7", "♣"), card("7", "♦")];
  player.hand = [...sevens, card("2"), card("3"), card("4")];
  room.discardPile = [card("7", "♠")];
  const drawCount = room.drawPile.length;
  performAction(room, player.id, { type: "play", cardIds: sevens.map(item => item.id) });
  assert.equal(player.hand.length, 3);
  assert.equal(room.drawPile.length, drawCount);
  assert.equal(room.discardPile.at(-1).id, sevens[1].id);
  assert.equal(room.currentPlayerId, guest.id);
});

test("a sequence touching either endpoint plays without drawing", () => {
  for (const topRank of ["4", "6"]) {
    const { room, player } = makeTwoPlayerRoom();
    const sequence = [card("4"), card("5"), card("6")];
    player.hand = [...sequence, card("2", "♣"), card("3", "♣")];
    room.discardPile = [card(topRank, "♣")];
    performAction(room, player.id, { type: "play", cardIds: sequence.map(item => item.id) });
    assert.equal(player.hand.length, 2);
    assert.equal(room.awaitingDraw, false);
  }
});

test("invalid sequence and out-of-turn actions are rejected", () => {
  const { room, player, guest } = makeTwoPlayerRoom();
  const invalid = [card("4"), card("6"), card("7")];
  player.hand = [...invalid, card("2", "♣"), card("3", "♣")];
  assert.throws(() => performAction(room, player.id, { type: "play", cardIds: invalid.map(item => item.id) }), /valid sequence/);
  assert.throws(() => performAction(room, guest.id, { type: "draw" }), /not your turn/);
});

test("a nonmatching single is placed before the player must draw", () => {
  const { room, player, guest } = makeTwoPlayerRoom();
  const unmatched = card("4");
  const previousTop = card("9", "♠");
  player.hand = [unmatched, card("2", "♣"), card("3", "♣"), card("5", "♣"), card("6", "♣")];
  room.discardPile = [previousTop];
  performAction(room, player.id, { type: "play", cardIds: [unmatched.id] });
  assert.equal(player.hand.length, 4);
  assert.equal(room.discardPile.at(-1).id, unmatched.id);
  assert.equal(room.awaitingDraw, true);
  assert.equal(room.currentPlayerId, player.id);
  performAction(room, player.id, { type: "draw", source: "discard" });
  assert.equal(player.hand.length, 5);
  assert.equal(player.hand.some(item => item.id === previousTop.id), true);
  assert.equal(room.discardPile.at(-1).id, unmatched.id);
  assert.equal(room.awaitingDraw, false);
  assert.equal(room.currentPlayerId, guest.id);
});

test("a nonmatching group is placed before drawing the previous top discard", () => {
  const { room, player } = makeTwoPlayerRoom();
  const sequence = [card("4"), card("5"), card("6")];
  const previousTop = card("9", "♣");
  player.hand = [...sequence, card("2", "♣"), card("3", "♣")];
  room.discardPile = [card("8", "♣"), previousTop];
  performAction(room, player.id, {
    type: "play",
    cardIds: sequence.map(item => item.id)
  });
  assert.equal(room.discardPile.at(-1).id, sequence[2].id);
  assert.equal(room.awaitingDraw, true);
  assert.equal(player.hand.length, 2);
  performAction(room, player.id, { type: "draw", source: "discard" });
  assert.equal(player.hand.length, 3);
  assert.equal(player.hand.some(item => item.id === previousTop.id), true);
  assert.equal(room.discardPile.at(-1).id, sequence[2].id);
  assert.equal(room.currentPlayerId, room.players[1].id);
});

test("taking the previous top preserves the card just played on top", () => {
  const { room, player, guest } = makeTwoPlayerRoom();
  const discard = card("9", "♣");
  const unmatched = card("4", "♠");
  player.hand = [unmatched, card("2"), card("3"), card("5"), card("6")];
  room.discardPile = [discard];
  performAction(room, player.id, { type: "play", cardIds: [unmatched.id] });
  performAction(room, player.id, { type: "draw", source: "discard" });
  assert.equal(player.hand.includes(discard), true);
  assert.equal(room.discardPile.length, 1);
  assert.equal(room.discardPile.at(-1).id, unmatched.id);
  assert.equal(room.currentPlayerId, guest.id);
});

test("a nonmatching card can be followed by a draw from the deck", () => {
  const { room, player, guest } = makeTwoPlayerRoom();
  const unmatched = card("4");
  player.hand = [unmatched, card("2", "♣"), card("3", "♣"), card("5", "♣"), card("6", "♣")];
  room.discardPile = [card("9", "♠")];
  performAction(room, player.id, { type: "play", cardIds: [unmatched.id] });
  assert.equal(room.awaitingDraw, true);
  performAction(room, player.id, { type: "draw", source: "deck" });
  assert.equal(player.hand.length, 5);
  assert.equal(room.discardPile.at(-1).id, unmatched.id);
  assert.equal(room.currentPlayerId, guest.id);
  const view = projectRoom(room, player.id);
  assert.equal(view.topCard.id, unmatched.id);
  assert.equal(view.canTakeDiscard, false);
});

test("show succeeds only when strictly lower, and a tie adds the penalty", () => {
  const successful = makeTwoPlayerRoom();
  successful.player.hand = [card("2")];
  successful.guest.hand = [card("5")];
  performAction(successful.room, successful.player.id, { type: "show" });
  assert.equal(successful.room.summary.successful, true);
  assert.equal(successful.player.score, 0);
  assert.equal(successful.guest.score, 5);

  const tied = makeTwoPlayerRoom();
  tied.player.hand = [card("5")];
  tied.guest.hand = [card("5", "♣")];
  performAction(tied.room, tied.player.id, { type: "show" });
  assert.equal(tied.room.summary.successful, false);
  assert.equal(tied.room.summary.rows[0].penalty, 20);
  assert.equal(tied.player.score, 25);
  assert.equal(tied.guest.score, 5);
});

test("a failed show can eliminate a player at 150 points", () => {
  const { room, player, guest } = makeTwoPlayerRoom();
  player.score = 140;
  player.hand = [card("5")];
  guest.hand = [card("5", "♣")];
  performAction(room, player.id, { type: "show" });
  assert.equal(player.score, 165);
  assert.equal(room.phase, "gameOver");
});
