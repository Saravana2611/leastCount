(function () {
  "use strict";

  const SUITS = ["♣", "♦", "♥", "♠"];
  const RANKS = [
    { name: "A", value: 1 }, { name: "2", value: 2 }, { name: "3", value: 3 },
    { name: "4", value: 4 }, { name: "5", value: 5 }, { name: "6", value: 6 },
    { name: "7", value: 7 }, { name: "8", value: 8 }, { name: "9", value: 9 },
    { name: "10", value: 10 }, { name: "J", value: 0 }, { name: "Q", value: 10 },
    { name: "K", value: 10 }
  ];

  function cardPoints(card) {
    if (card.rank === "J") return 0;
    if (card.rank === "A") return 1;
    return ["Q", "K"].includes(card.rank) ? 10 : Number(card.rank);
  }

  function isSequence(cards, minimum = 3, aceAfterKing = false) {
    if (!Array.isArray(cards) || cards.length < minimum || cards.length < 2) return false;
    if (cards.some(card => card.suit !== cards[0].suit)) return false;
    const rankIndices = sequencePositions(cards, aceAfterKing);
    if (new Set(rankIndices).size !== cards.length) return false;
    const sorted = [...rankIndices].sort((a, b) => a - b);
    return sorted.every((index, i) => i === 0 || index === sorted[i - 1] + 1);
  }

  function sequencePositions(cards, aceAfterKing) {
    const hasAceAndFace = aceAfterKing && cards.some(card => card.rank === "A") &&
      cards.some(card => ["J", "Q", "K"].includes(card.rank));
    return cards.map(card => {
      const position = RANKS.findIndex(rank => rank.name === card.rank);
      return card.rank === "A" && hasAceAndFace ? RANKS.length : position;
    });
  }

  function isOrderedSequence(cards, aceAfterKing) {
    const positions = sequencePositions(cards, aceAfterKing);
    const ascending = positions.every((position, index) => index === 0 || position > positions[index - 1]);
    const descending = positions.every((position, index) => index === 0 || position < positions[index - 1]);
    return ascending || descending;
  }

  function classifyPlay(cards, options = {}) {
    if (!Array.isArray(cards) || cards.length === 0) return { valid: false, reason: "Select at least one card." };
    if (cards.length > 1 && cards.every(card => card.rank === cards[0].rank)) {
      return { valid: true, type: "matching", rank: cards[0].rank };
    }
    if (isSequence(cards, options.sequenceMinimum || 3, !!options.aceAfterKing)) {
      const positions = sequencePositions(cards, options.aceAfterKing);
      const sorted = cards.map((card, index) => ({ card, position: positions[index] })).sort((a, b) => a.position - b.position);
      return { valid: true, type: "sequence", low: sorted[0].card.rank, high: sorted[sorted.length - 1].card.rank };
    }
    if (cards.length === 1) return { valid: true, type: "single" };
    return { valid: false, reason: "Those cards are not a matching rank or a consecutive sequence in one suit." };
  }

  function playMatchesTop(cards, play, top) {
    if (!top) return false;
    if (play.type === "matching" || play.type === "single") return cards.some(card => card.rank === top.rank);
    return play.type === "sequence" && (play.low === top.rank || play.high === top.rank);
  }

  function makeDeck(deckCount) {
    const deck = [];
    for (let deckNumber = 0; deckNumber < deckCount; deckNumber++) {
      for (const suit of SUITS) {
        for (const rank of RANKS) {
          deck.push({ id: `${deckNumber}-${suit}-${rank.name}`, rank: rank.name, suit, value: rank.value });
        }
      }
    }
    return deck;
  }

  function shuffle(cards) {
    for (let i = cards.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [cards[i], cards[j]] = [cards[j], cards[i]];
    }
    return cards;
  }

  function getHandValue(hand) {
    return hand.reduce((sum, card) => sum + cardPoints(card), 0);
  }

  function calculateShowOutcome(players, showerIndex) {
    const values = players.map(player => getHandValue(player.hand));
    const showerValue = values[showerIndex];
    const successful = values.every((value, index) => index === showerIndex || showerValue < value);
    const roundScores = values.map((value, index) =>
      index === showerIndex ? (successful ? 0 : showerValue + 20) : value);
    return { values, roundScores, successful };
  }

  function firstEliminatedPlayer(players) {
    return players.find(player => player.score >= 150) || null;
  }

  function findFreePlay(hand, top, options) {
    const groups = [];
    const ranks = new Map();
    hand.forEach(card => {
      if (!ranks.has(card.rank)) ranks.set(card.rank, []);
      ranks.get(card.rank).push(card);
    });
    (ranks.get(top.rank) || []).forEach(card => groups.push([card]));
    const matching = ranks.get(top.rank) || [];
    if (matching.length > 1) groups.push(matching);

    for (const suit of SUITS) {
      const suited = hand.filter(card => card.suit === suit).sort((a, b) =>
        RANKS.findIndex(rank => rank.name === a.rank) - RANKS.findIndex(rank => rank.name === b.rank));
      for (let start = 0; start < suited.length; start++) {
        for (let end = start + options.sequenceMinimum - 1; end < suited.length; end++) {
          const group = suited.slice(start, end + 1);
          if (!isSequence(group, options.sequenceMinimum, options.aceAfterKing)) continue;
          const positions = sequencePositions(group, options.aceAfterKing);
          const ordered = group.map((card, index) => ({ card, position: positions[index] }))
            .sort((a, b) => a.position - b.position).map(item => item.card);
          const play = classifyPlay(ordered, options);
          if (playMatchesTop(ordered, play, top)) groups.push(ordered);
        }
      }
    }
    return groups.sort((a, b) => {
      const score = group => group.reduce((sum, card) => sum + cardPoints(card), 0) + group.length * 0.25;
      return score(b) - score(a);
    })[0] || null;
  }

  const state = {
    players: [],
    drawPile: [],
    discardPile: [],
    currentIndex: 0,
    round: 1,
    phase: "setup",
    awaitingDraw: false,
    pendingDiscardCardId: null,
    selected: [],
    rules: { sequenceMinimum: 3, aceAfterKing: false, autoShow: true },
    canDrawFromDeck: true,
    canTakeDiscard: true,
    online: false,
    isHost: false,
    roomCode: null,
    playerId: null,
    hostPeerId: null,
    peer: null,
    peerConnection: null,
    peerConnections: new Map(),
    maxPlayers: 4,
    onlineSnapshot: null,
    actionPending: false,
    toastTimer: null
  };

  const $ = id => document.getElementById(id);

  function log(message) {
    const item = document.createElement("li");
    item.textContent = message;
    $("activityLog").prepend(item);
    while ($("activityLog").children.length > 9) $("activityLog").lastElementChild.remove();
  }

  function notify(message) {
    const toast = $("toast");
    toast.textContent = message;
    toast.classList.add("visible");
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => toast.classList.remove("visible"), 2800);
    $("turnMessage").textContent = message;
  }

  function getCurrentPlayer() {
    return state.players[state.currentIndex];
  }

  function currentIsHuman() {
    return state.phase === "playing" && getCurrentPlayer() && getCurrentPlayer().human;
  }

  function renderCard(card, compact = false) {
    const el = document.createElement("div");
    el.className = `playing-card ${card.suit === "♥" || card.suit === "♦" ? "red" : ""}`;
    if (compact) el.classList.add("compact");
    el.innerHTML = `<span class="corner">${card.rank}<small>${card.suit}</small></span><span class="center-suit">${card.suit}</span>`;
    el.setAttribute("aria-label", `${card.rank} ${card.suit}`);
    return el;
  }

  function render() {
    if (state.phase === "setup") return;
    $("roundNumber").textContent = state.round;
    $("drawCount").textContent = state.drawPile.length;
    const top = state.discardPile[state.discardPile.length - 1];
    const discardCard = top ? renderCard(top) : document.createElement("div");
    if (!top) {
      discardCard.className = "playing-card empty-discard";
      discardCard.setAttribute("aria-label", "Discard pile is empty");
      discardCard.textContent = "EMPTY";
    }
    discardCard.id = "discardTop";
    discardCard.classList.add("discard-top");
    $("discardTop").replaceWith(discardCard);

    const opponents = $("opponents");
    opponents.replaceChildren();
    state.players.filter(player => !player.human).forEach(player => {
      const seat = document.createElement("div");
      seat.className = `opponent${player === getCurrentPlayer() ? " active" : ""}`;
      const avatar = document.createElement("span");
      avatar.className = "avatar";
      avatar.textContent = player.name.slice(0, 1);
      const name = document.createElement("strong");
      name.className = "opponent-name";
      name.textContent = player.name;
      const meta = document.createElement("span");
      meta.className = "opponent-meta";
      meta.textContent = `${player.hand.length} cards · ${player.score} pts`;
      const backs = document.createElement("span");
      backs.className = "opponent-cards";
      backs.setAttribute("aria-label", `${player.hand.length} face-down cards`);
      player.hand.forEach(() => {
        const back = document.createElement("i");
        back.className = "mini-back";
        backs.append(back);
      });
      seat.append(avatar, name, meta, backs);
      opponents.append(seat);
    });

    const human = state.players.find(player => player.human);
    $("humanName").textContent = human.name;
    $("humanMeta").textContent = `${human.hand.length} cards · ${human.score} pts`;
    $("humanAvatar").classList.toggle("active", currentIsHuman());
    const hand = $("humanHand");
    hand.replaceChildren();
    human.hand.forEach(card => {
      const cardEl = document.createElement("button");
      cardEl.type = "button";
      cardEl.disabled = state.awaitingDraw;
      cardEl.className = `hand-card${card.suit === "♥" || card.suit === "♦" ? " red" : ""}${state.selected.includes(card.id) ? " selected" : ""}`;
      cardEl.setAttribute("aria-label", `${card.rank} ${card.suit}, ${cardPoints(card)} points${state.selected.includes(card.id) ? ", selected" : ""}`);
      cardEl.setAttribute("aria-pressed", String(state.selected.includes(card.id)));
      cardEl.innerHTML = `<span class="corner">${card.rank}<small>${card.suit}</small></span><span class="center-suit">${card.suit}</span><span class="card-value">${cardPoints(card)} pts</span>`;
      if (state.selected.includes(card.id)) {
        const order = document.createElement("span");
        order.className = "selection-order";
        order.textContent = state.selected.indexOf(card.id) + 1;
        cardEl.append(order);
      }
      cardEl.addEventListener("click", () => toggleSelection(card.id));
      hand.append(cardEl);
    });
    $("selectionNote").textContent = state.awaitingDraw
      ? "Choose a draw source to finish your turn"
      : state.selected.length
      ? `${state.selected.length} selected · last card becomes the top discard`
      : "Select one or more cards";
    $("turnMessage").textContent = state.phase === "playing"
      ? (currentIsHuman()
        ? (state.awaitingDraw
          ? "Your card is down. Draw from the deck or previous discard to finish."
          : "Your turn. Match the discard or play a card.")
        : (state.online ? `Waiting for ${getCurrentPlayer().name} to play…` : `${getCurrentPlayer().name} is thinking…`))
      : "Round complete.";
    const canDrawFromDeck = state.online
      ? state.canDrawFromDeck
      : (state.drawPile.length > 0 || state.discardPile.length > 1);
    const canTakeDiscard = state.online
      ? state.canTakeDiscard
      : Boolean(state.awaitingDraw && state.pendingDiscardCardId &&
        state.discardPile.some(card => card.id === state.pendingDiscardCardId));
    $("playButton").disabled = !currentIsHuman() || state.awaitingDraw || state.selected.length === 0 || state.actionPending;
    $("drawButton").disabled = !currentIsHuman() || !state.awaitingDraw || state.actionPending || !canDrawFromDeck;
    $("drawPile").disabled = !currentIsHuman() || !state.awaitingDraw || state.actionPending || !canDrawFromDeck;
    $("takeDiscardButton").disabled = !currentIsHuman() || !state.awaitingDraw || state.actionPending || !canTakeDiscard;
    $("cancelButton").disabled = !currentIsHuman() || state.awaitingDraw || state.selected.length === 0 || state.actionPending;
    $("showButton").disabled = !currentIsHuman() || state.awaitingDraw || state.actionPending;
  }

  function startGame() {
    state.online = false;
    state.isHost = false;
    state.onlineSnapshot = null;
    const playerCount = Number($("playerCount").value);
    state.rules = {
      sequenceMinimum: $("minimumSequence").checked ? 3 : 2,
      aceAfterKing: $("aceAfterKing").checked,
      autoShow: $("autoShow").checked
    };
    state.players = [
      { id: 0, name: "You", human: true, hand: [], score: 0 },
      ...Array.from({ length: playerCount - 1 }, (_, index) => ({
        id: index + 1, name: ["Mara", "Theo", "Jules", "Nico", "Sage"][index], human: false, hand: [], score: 0
      }))
    ];
    $("setupScreen").hidden = true;
    $("gameScreen").hidden = false;
    $("activityLog").replaceChildren();
    state.round = 1;
    beginRound();
  }

  function beginRound() {
    const deckCount = state.players.length >= 5 ? 2 : 1;
    const deck = shuffle(makeDeck(deckCount));
    state.players.forEach(player => {
      player.hand = deck.splice(0, 5);
    });
    state.drawPile = deck;
    state.discardPile = [state.drawPile.pop()];
    state.currentIndex = 0;
    state.phase = "playing";
    state.awaitingDraw = false;
    state.pendingDiscardCardId = null;
    state.summary = null;
    state.selected = [];
    $("summaryModal").hidden = true;
    log(`Round ${state.round} is underway. You have the first turn.`);
    render();
  }

  function toggleSelection(id) {
    if (!currentIsHuman() || state.awaitingDraw) return;
    const index = state.selected.indexOf(id);
    if (index >= 0) state.selected.splice(index, 1);
    else state.selected.push(id);
    render();
  }

  function refillDrawPile() {
    if (state.drawPile.length) return true;
    if (state.discardPile.length <= 1) return false;
    const top = state.discardPile.pop();
    state.drawPile = shuffle(state.discardPile.splice(0));
    state.discardPile = [top];
    log("The discard pile was reshuffled into the draw pile.");
    return state.drawPile.length > 0;
  }

  function drawOne(player, quiet = false, source = "deck") {
    let card;
    if (source === "discard") {
      const discardIndex = state.discardPile.findIndex(item => item.id === state.pendingDiscardCardId);
      if (discardIndex < 0) {
        if (!quiet) notify("The previous top discard is no longer available.");
        return null;
      }
      [card] = state.discardPile.splice(discardIndex, 1);
    } else {
      if (!refillDrawPile()) {
        if (!quiet) notify("There are no cards left to draw.");
        return null;
      }
      card = state.drawPile.pop();
    }
    player.hand.push(card);
    if (!quiet) log(source === "discard"
      ? `${player.name} took the previous top discard.`
      : `${player.name} drew a card.`);
    return card;
  }

  function playSelected() {
    if (!currentIsHuman()) return;
    const human = getCurrentPlayer();
    const cards = state.selected.map(id => human.hand.find(card => card.id === id)).filter(Boolean);
    const play = classifyPlay(cards, state.rules);
    if (!play.valid) {
      notify(play.reason);
      return;
    }
    if (play.type === "sequence" && !isOrderedSequence(cards, state.rules.aceAfterKing)) {
      notify("Click sequence cards in ascending or descending order; the last card becomes the top discard.");
      return;
    }
    if (state.online) {
      sendOnlineAction({ type: "play", cardIds: [...state.selected] });
      return;
    }
    finishPlay(human, cards, play);
  }

  function finishPlay(player, cards, play) {
    const previousTop = state.discardPile[state.discardPile.length - 1] || null;
    const matches = playMatchesTop(cards, play, previousTop);
    const chosenIds = new Set(cards.map(card => card.id));
    player.hand = player.hand.filter(card => !chosenIds.has(card.id));
    const ordered = [...cards];
    if (play.type === "sequence" && !isOrderedSequence(ordered, state.rules.aceAfterKing)) {
      player.hand.push(...cards);
      notify("Click sequence cards in ascending or descending order; the last card becomes the top discard.");
      render();
      return;
    }
    state.discardPile.push(...ordered);
    state.selected = [];
    state.pendingDiscardCardId = matches ? null : previousTop && previousTop.id;
    state.awaitingDraw = !matches;
    const labels = cards.map(card => `${card.rank}${card.suit}`).join(", ");
    log(`${player.name} played ${labels}${matches ? "." : " and must draw one card to finish the turn."}`);
    if (!matches) {
      if (player.remote) {
        render();
        return;
      }
      if (player.human) {
        render();
        return;
      }
      const source = state.drawPile.length || state.discardPile.length > 1 ? "deck" : "discard";
      if (!drawOne(player, false, source)) {
        render();
        return;
      }
      state.awaitingDraw = false;
      state.pendingDiscardCardId = null;
      advanceTurn();
      return;
    }
    if (player.hand.length === 0 && state.rules.autoShow) {
      resolveShow(player, true);
      return;
    }
    advanceTurn();
  }

  function drawForHuman() {
    return drawFromSource("deck");
  }

  function takeDiscardForHuman() {
    return drawFromSource("discard");
  }

  function drawFromSource(source) {
    if (!currentIsHuman() || !state.awaitingDraw) return;
    if (state.online) {
      sendOnlineAction({ type: "draw", source });
      return;
    }
    const human = getCurrentPlayer();
    if (!drawOne(human, false, source)) return;
    state.awaitingDraw = false;
    state.pendingDiscardCardId = null;
    advanceTurn();
  }

  function advanceTurn() {
    state.currentIndex = (state.currentIndex + 1) % state.players.length;
    state.awaitingDraw = false;
    state.pendingDiscardCardId = null;
    state.selected = [];
    render();
    if (!state.online && !getCurrentPlayer().human) setTimeout(runComputerTurn, 850);
  }

  function show() {
    if (!currentIsHuman() || state.awaitingDraw) return;
    if (state.online) {
      sendOnlineAction({ type: "show" });
      return;
    }
    resolveShow(getCurrentPlayer(), false);
  }

  function resolveShow(shower, automatic) {
    const showerIndex = state.players.indexOf(shower);
    const outcome = calculateShowOutcome(state.players, showerIndex);
    const { values: totals, roundScores, successful } = outcome;
    const showerValue = totals[showerIndex];
    state.players.forEach((player, index) => { player.score += roundScores[index]; });
    const eliminated = firstEliminatedPlayer(state.players);
    state.phase = eliminated ? "gameOver" : "roundEnd";
    state.awaitingDraw = false;
    state.pendingDiscardCardId = null;
    state.selected = [];
    state.summary = {
      showerId: shower.id,
      successful,
      automatic,
      rows: state.players.map((player, index) => ({
        playerId: player.id,
        name: player.name,
        hand: player.hand.map(card => ({ ...card })),
        value: totals[index],
        penalty: player === shower && !successful ? 20 : 0,
        roundScore: roundScores[index],
        total: player.score
      }))
    };
    const title = successful
      ? (shower.human ? "You called it right." : `${shower.name} called it right.`)
      : (shower.human ? "Your show missed." : `${shower.name}'s show was too soon.`);
    const message = automatic
      ? `${shower.name} had no cards left and showed automatically. ${successful ? "A perfect low hand." : "A player tied or beat that hand."}`
      : `${shower.name} showed with ${showerValue} points. ${successful ? "A perfect low hand." : "A lower hand or tie adds a 20-point penalty."}`;
    log(`${title} Round scores are in.`);

    const rows = $("summaryRows");
    rows.replaceChildren();
    state.players.forEach((player, index) => {
      const row = document.createElement("tr");
      if (player === shower) row.classList.add("highlight");
      const hand = player.hand.map(card => `${card.rank}${card.suit}`).join(" ") || "No cards";
      const penalty = player === shower && !successful ? "20" : "—";
      row.innerHTML = `<td>${player.name}${player === shower ? " · show" : ""}</td><td>${hand}</td><td>${totals[index]}</td><td>${penalty}</td><td>${roundScores[index]}</td><td>${player.score}</td>`;
      rows.append(row);
    });
    $("summaryTitle").textContent = successful ? "The count is in." : "The show missed.";
    $("summaryMessage").textContent = message;
    $("summaryEyebrow").textContent = `ROUND ${state.round} COMPLETE`;
    if (eliminated) {
      $("summaryTitle").textContent = `${eliminated.name} is out.`;
      $("summaryMessage").textContent = `${eliminated.name} reached ${eliminated.score} points. The game is over.`;
      $("nextRoundButton").hidden = true;
      $("playAgainButton").hidden = false;
    } else {
      $("nextRoundButton").hidden = false;
      $("playAgainButton").hidden = true;
    }
    $("summaryModal").hidden = false;
    render();
  }

  function listCandidateGroups(hand) {
    const candidates = hand.map(card => [card]);
    const byRank = new Map();
    hand.forEach(card => {
      if (!byRank.has(card.rank)) byRank.set(card.rank, []);
      byRank.get(card.rank).push(card);
    });
    byRank.forEach(group => { if (group.length > 1) candidates.push(group); });
    for (const suit of SUITS) {
      const suited = hand.filter(card => card.suit === suit).sort((a, b) =>
        sequencePositions([a], state.rules.aceAfterKing)[0] - sequencePositions([b], state.rules.aceAfterKing)[0]);
      for (let i = 0; i < suited.length; i++) {
        for (let j = i + state.rules.sequenceMinimum - 1; j < suited.length; j++) {
          const group = suited.slice(i, j + 1);
          if (isSequence(group, state.rules.sequenceMinimum, state.rules.aceAfterKing)) candidates.push(group);
        }
      }
    }
    return candidates;
  }

  function runComputerTurn() {
    if (state.phase !== "playing" || getCurrentPlayer().human) return;
    const player = getCurrentPlayer();
    const top = state.discardPile[state.discardPile.length - 1];
    const freeGroup = findFreePlay(player.hand, top, state.rules);
    if (freeGroup) {
      const play = classifyPlay(freeGroup, state.rules);
      finishPlay(player, freeGroup, play);
      return;
    }

    if (state.rules.autoShow && player.hand.length === 0) {
      resolveShow(player, true);
      return;
    }
    const handValue = getHandValue(player.hand);
    const shortestOpposingHand = Math.min(...state.players.filter(other => other !== player).map(other => other.hand.length));
    const showThreshold = shortestOpposingHand <= 2 ? 2 : 5;
    if (handValue <= showThreshold) {
      resolveShow(player, false);
      return;
    }

    const group = listCandidateGroups(player.hand)
      .filter(cards => cards.length > 1 && !playMatchesTop(cards, classifyPlay(cards, state.rules), top))
      .sort((a, b) => b.reduce((sum, card) => sum + cardPoints(card), 0) - a.reduce((sum, card) => sum + cardPoints(card), 0))[0];
    if (group && group.reduce((sum, card) => sum + cardPoints(card), 0) >= 12) {
      const play = classifyPlay(group, state.rules);
      const orderedGroup = play.type === "sequence"
        ? group.map((card, index) => ({ card, position: sequencePositions(group, state.rules.aceAfterKing)[index] }))
          .sort((a, b) => a.position - b.position).map(item => item.card)
        : group;
      finishPlay(player, orderedGroup, play);
      return;
    }

    const discard = [...player.hand].sort((a, b) => cardPoints(b) - cardPoints(a))[0];
    finishPlay(player, [discard], { type: "single" });
  }

  function getRoomStorageKey(code) {
    return `least-count-room:${code}`;
  }

  function readSavedRoom(code) {
    try {
      const saved = localStorage.getItem(getRoomStorageKey(code));
      return saved ? JSON.parse(saved) : null;
    } catch (error) {
      notify(`Could not read the saved room session: ${error.message}`);
      return null;
    }
  }

  function saveRoomSession(code, token) {
    try {
      localStorage.setItem(getRoomStorageKey(code), JSON.stringify({ token }));
    } catch (error) {
      notify(`Room joined, but this browser could not save its reconnect token: ${error.message}`);
    }
  }

  function setupName() {
    const name = $("playerName").value.trim();
    if (!name) throw new Error("Enter your name before joining.");
    return name.slice(0, 20);
  }

  function randomRoomCode() {
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    return Array.from({ length: 6 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join("");
  }

  function peerIdForCode(code) {
    return `least-count-${code.toLowerCase()}`;
  }

  function randomToken() {
    return typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  }

  function getSetupRules() {
    return {
      sequenceMinimum: $("minimumSequence").checked ? 3 : 2,
      aceAfterKing: $("aceAfterKing").checked,
      autoShow: $("autoShow").checked
    };
  }

  function createOnlineRoom() {
    const button = $("createRoomButton");
    if (button.disabled) return;
    button.disabled = true;
    try {
      if (typeof Peer === "undefined") throw new Error("PeerJS did not load. Check your internet connection and reload.");
      const name = setupName();
      startHostPeer(name, 0);
    } catch (error) {
      notify(error.message);
      button.disabled = false;
    }
  }

  function startHostPeer(name, attempt) {
    if (attempt >= 3) {
      notify("Could not reserve a room code with PeerJS. Please try again.");
      $("createRoomButton").disabled = false;
      return;
    }
    const code = randomRoomCode();
    const peer = new Peer(peerIdForCode(code));
    state.peer = peer;
    peer.on("open", () => {
      if (state.peer !== peer) return;
      state.online = true;
      state.isHost = true;
      state.roomCode = code;
      state.hostPeerId = peer.id;
      state.playerId = "host";
      state.maxPlayers = Number($("playerCount").value);
      state.rules = getSetupRules();
      state.players = [{
        id: "host", name, human: true, remote: false, online: true,
        isHost: true, hand: [], score: 0
      }];
      state.round = 0;
      state.phase = "waiting";
      state.awaitingDraw = false;
      state.pendingDiscardCardId = null;
      state.summary = null;
      state.selected = [];
      state.peerConnections.clear();
      $("activityLog").replaceChildren();
      log(`${name} created the room.`);
      $("createRoomButton").disabled = false;
      refreshHostView();
    });
    peer.on("connection", connection => {
      connection.on("data", message => handleHostMessage(connection, message));
      connection.on("close", () => handlePeerDisconnect(connection));
      connection.on("error", error => notify(`Peer connection error: ${error.message}`));
    });
    peer.on("disconnected", () => {
      if (!peer.destroyed) peer.reconnect();
    });
    peer.on("error", error => {
      if (state.peer !== peer) return;
      if (error.type === "unavailable-id" && !state.online) {
        peer.destroy();
        startHostPeer(name, attempt + 1);
        return;
      }
      if (!state.online) {
        state.peer = null;
        peer.destroy();
        $("createRoomButton").disabled = false;
      }
      notify(error.type === "network"
        ? "PeerJS could not reach its signaling service. Check your internet connection."
        : `PeerJS error: ${error.message}`);
    });
  }

  function joinOnlineRoom() {
    const code = $("roomCodeInput").value.trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(code)) {
      notify("Enter the six-character room code.");
      return;
    }
    const button = $("joinRoomButton");
    if (button.disabled) return;
    button.disabled = true;
    try {
      if (typeof Peer === "undefined") throw new Error("PeerJS did not load. Check your internet connection and reload.");
      connectGuest(code, setupName(), readSavedRoom(code)?.token || null);
    } catch (error) {
      notify(error.message);
      button.disabled = false;
    }
  }

  function connectGuest(code, name, token) {
    const peer = new Peer();
    state.peer = peer;
    state.online = true;
    state.isHost = false;
    state.roomCode = code;
    state.hostPeerId = peerIdForCode(code);
    state.phase = "waiting";
    $("lobbyStatus").textContent = "Connecting to the host…";
    $("setupScreen").hidden = true;
    $("lobbyScreen").hidden = false;
    $("gameScreen").hidden = true;
    $("lobbyLeaveButton").disabled = false;
    peer.on("open", () => openGuestConnection(peer, code, name, token));
    peer.on("disconnected", () => {
      if (!peer.destroyed) peer.reconnect();
    });
    peer.on("error", error => {
      if (error.type === "network") notify("PeerJS could not reach its signaling service. Check your internet connection.");
      else if (error.type !== "peer-unavailable") notify(`PeerJS error: ${error.message}`);
      if (error.type === "peer-unavailable") {
        notify("That room is not reachable. Check the code and make sure the host is online.");
        $("joinRoomButton").disabled = false;
        if (state.peer === peer) {
          peer.destroy();
          state.peer = null;
          state.peerConnection = null;
          state.online = false;
          state.phase = "setup";
          $("setupScreen").hidden = false;
          $("lobbyScreen").hidden = true;
          $("newGameButton").textContent = "New game";
        }
      }
    });
  }

  function openGuestConnection(peer, code, name, token) {
    if (!state.online || state.isHost || state.peer !== peer) return;
    const connection = peer.connect(peerIdForCode(code), { reliable: true });
    state.peerConnection = connection;
    connection.on("open", () => connection.send({ type: "join", name, token }));
    connection.on("data", message => {
      if (!message || typeof message !== "object") return;
      if (message.type === "joined") {
        state.playerId = message.playerId;
        saveRoomSession(code, message.token);
        $("lobbyStatus").textContent = "";
        applyOnlineSnapshot(message.snapshot);
        $("joinRoomButton").disabled = false;
      } else if (message.type === "snapshot") {
        applyOnlineSnapshot(message.snapshot);
      } else if (message.type === "error") {
        state.actionPending = false;
        if (!state.playerId) {
          if (state.peer && !state.peer.destroyed) state.peer.destroy();
          state.peer = null;
          state.peerConnection = null;
          state.online = false;
          state.phase = "setup";
          $("setupScreen").hidden = false;
          $("lobbyScreen").hidden = true;
          $("gameScreen").hidden = true;
          $("newGameButton").textContent = "New game";
        } else {
          render();
        }
        notify(message.message || "The host rejected that action.");
        $("joinRoomButton").disabled = false;
      }
    });
    connection.on("close", () => {
      if (!state.online || state.isHost || state.peer !== peer) return;
      $("lobbyStatus").textContent = "Connection interrupted. Reconnecting…";
      $("turnMessage").textContent = "Connection interrupted. Reconnecting…";
      setTimeout(() => openGuestConnection(peer, code, name, token || readSavedRoom(code)?.token || null), 1600);
    });
    connection.on("error", error => notify(`Room connection error: ${error.message}`));
  }

  function handleHostMessage(connection, message) {
    if (!message || typeof message !== "object") return;
    if (message.type === "join") {
      acceptPeerPlayer(connection, message);
      return;
    }
    const playerId = [...state.peerConnections.entries()].find(([, current]) => current === connection)?.[0];
    if (!playerId || message.type !== "action") return;
    try {
      if (message.playerId !== playerId) throw new Error("That player identity does not match this connection.");
      applyHostAction(playerId, message.action || {});
      publishHostState();
    } catch (error) {
      connection.send({ type: "error", message: error.message });
    }
  }

  function acceptPeerPlayer(connection, message) {
    if (!state.isHost || state.phase === "setup") return;
    if ([...state.peerConnections.values()].includes(connection)) {
      connection.send({ type: "error", message: "This connection has already joined the room." });
      return;
    }
    const name = typeof message.name === "string" ? message.name.trim().slice(0, 20) : "";
    if (!name) {
      connection.send({ type: "error", message: "Enter a name before joining." });
      return;
    }
    const token = typeof message.token === "string" ? message.token : "";
    let player = token ? state.players.find(candidate => candidate.token === token) : null;
    if (player && player.online) {
      connection.send({ type: "error", message: "That player is already connected." });
      return;
    }
    if (!player) {
      if (state.phase !== "waiting") {
        connection.send({ type: "error", message: "This game has already started." });
        return;
      }
      if (state.players.length >= state.maxPlayers) {
        connection.send({ type: "error", message: "This room is full." });
        return;
      }
      player = {
        id: `p-${randomToken()}`, name, token: randomToken(), human: false,
        remote: true, online: true, isHost: false, hand: [], score: 0
      };
      state.players.push(player);
      log(`${name} joined the room.`);
    } else {
      player.name = name;
      player.online = true;
      log(`${name} reconnected.`);
    }
    state.peerConnections.set(player.id, connection);
    connection.send({
      type: "joined",
      playerId: player.id,
      token: player.token,
      snapshot: buildPeerSnapshot(player.id)
    });
    publishHostState();
  }

  function handlePeerDisconnect(connection) {
    for (const [playerId, activeConnection] of state.peerConnections) {
      if (activeConnection !== connection) continue;
      state.peerConnections.delete(playerId);
      const player = state.players.find(candidate => candidate.id === playerId);
      if (player) {
        player.online = false;
        log(`${player.name} disconnected.`);
        publishHostState();
      }
      return;
    }
  }

  function applyHostAction(playerId, action) {
    const player = state.players.find(candidate => candidate.id === playerId);
    if (!player) throw new Error("You are no longer in this room.");
    if (action.type === "start") {
      if (playerId !== "host") throw new Error("Only the host can start the game.");
      if (state.phase !== "waiting") throw new Error("This game has already started.");
      if (state.players.length < 2) throw new Error("At least two players must join before starting.");
      state.round = 1;
      beginRound();
      return;
    }
    if (action.type === "nextRound") {
      if (playerId !== "host") throw new Error("Only the host can start the next round.");
      if (state.phase !== "roundEnd") throw new Error("The next round is not available.");
      state.round++;
      beginRound();
      return;
    }
    if (state.phase !== "playing") throw new Error("The game is not currently accepting turns.");
    if (getCurrentPlayer()?.id !== playerId) throw new Error("It is not your turn.");
    if (action.type === "draw") {
      if (!state.awaitingDraw) throw new Error("Play a card first; then draw to finish your turn.");
      if (action.source !== "deck" && action.source !== "discard") throw new Error("Choose either the deck or discard pile.");
      if (!drawOne(player, false, action.source || "deck")) throw new Error("There are no cards left to draw.");
      state.awaitingDraw = false;
      state.pendingDiscardCardId = null;
      advanceTurn();
      return;
    }
    if (action.type === "show") {
      if (state.awaitingDraw) throw new Error("Draw a card to finish your turn before showing.");
      resolveShow(player, false);
      return;
    }
    if (action.type !== "play" || !Array.isArray(action.cardIds) || action.cardIds.length < 1) {
      throw new Error("Choose a valid game action.");
    }
    if (state.awaitingDraw) throw new Error("Choose a draw source to finish your turn first.");
    if (new Set(action.cardIds).size !== action.cardIds.length) throw new Error("A card can only be selected once.");
    const cards = action.cardIds.map(id => player.hand.find(card => card.id === id));
    if (cards.some(card => !card)) throw new Error("Your selection contains a card that is not in your hand.");
    const play = classifyPlay(cards, state.rules);
    if (!play.valid) throw new Error(play.reason);
    if (play.type === "sequence" && !isOrderedSequence(cards, state.rules.aceAfterKing)) {
      throw new Error("Click sequence cards in ascending or descending order; the last card becomes the top discard.");
    }
    finishPlay(player, cards, play);
  }

  function buildPeerSnapshot(viewerId) {
    const topCard = state.discardPile[state.discardPile.length - 1] || null;
    const currentPlayer = state.phase === "playing" ? getCurrentPlayer() : null;
    return {
      code: state.roomCode,
      phase: state.phase,
      round: state.round,
      maxPlayers: state.maxPlayers,
      hostId: "host",
      currentPlayerId: currentPlayer ? currentPlayer.id : null,
      awaitingDraw: state.awaitingDraw && currentPlayer?.id === viewerId,
      drawCount: state.drawPile.length,
      canDrawFromDeck: state.awaitingDraw && (state.drawPile.length > 0 || state.discardPile.length > 1),
      canTakeDiscard: state.awaitingDraw && Boolean(state.pendingDiscardCardId) &&
        state.discardPile.some(card => card.id === state.pendingDiscardCardId),
      topCard: topCard ? { ...topCard } : null,
      rules: { ...state.rules },
      summary: state.summary,
      activity: Array.from($("activityLog").children, item => item.textContent),
      players: state.players.map(player => ({
        id: player.id,
        name: player.name,
        score: player.score,
        online: player.online,
        isHost: player.id === "host",
        cardCount: player.hand.length,
        ...(player.id === viewerId ? { hand: player.hand.map(card => ({ ...card })) } : {})
      }))
    };
  }

  function refreshHostView() {
    if (!state.isHost) return;
    const snapshot = buildPeerSnapshot("host");
    state.onlineSnapshot = snapshot;
    $("setupScreen").hidden = true;
    $("lobbyScreen").hidden = snapshot.phase !== "waiting";
    $("gameScreen").hidden = snapshot.phase === "waiting";
    $("newGameButton").textContent = "Leave room";
    renderLobby(snapshot);
    if (snapshot.phase === "waiting") {
      $("summaryModal").hidden = true;
      return;
    }
    if (snapshot.activity) {
      const activity = $("activityLog");
      activity.replaceChildren();
      snapshot.activity.forEach(message => {
        const item = document.createElement("li");
        item.textContent = message;
        activity.append(item);
      });
    }
    render();
    if (snapshot.phase === "roundEnd" || snapshot.phase === "gameOver") renderOnlineSummary(snapshot);
    else $("summaryModal").hidden = true;
  }

  function publishHostState() {
    if (!state.isHost) return;
    refreshHostView();
    for (const [playerId, connection] of state.peerConnections) {
      if (connection.open) connection.send({ type: "snapshot", snapshot: buildPeerSnapshot(playerId) });
    }
  }

  function applyOnlineSnapshot(snapshot) {
    state.onlineSnapshot = snapshot;
    state.online = true;
    state.isHost = false;
    state.roomCode = snapshot.code;
    state.maxPlayers = snapshot.maxPlayers;
    state.round = snapshot.round;
    state.rules = snapshot.rules;
    state.summary = snapshot.summary;
    state.actionPending = false;
    state.players = snapshot.players.map(player => ({
      id: player.id,
      name: player.name,
      human: player.id === state.playerId,
      remote: true,
      score: player.score,
      online: player.online,
      isHost: player.isHost,
      hand: player.id === state.playerId
        ? (player.hand || [])
        : Array.from({ length: player.cardCount }, (_, index) => ({ id: `hidden-${player.id}-${index}` }))
    }));
    state.currentIndex = Math.max(0, state.players.findIndex(player => player.id === snapshot.currentPlayerId));
    state.awaitingDraw = snapshot.awaitingDraw;
    state.pendingDiscardCardId = null;
    state.canDrawFromDeck = snapshot.canDrawFromDeck;
    state.canTakeDiscard = snapshot.canTakeDiscard;
    state.drawPile = Array.from({ length: snapshot.drawCount }, () => null);
    state.discardPile = snapshot.topCard ? [snapshot.topCard] : [];
    state.phase = snapshot.phase;
    const ownHand = state.players.find(player => player.human)?.hand || [];
    state.selected = state.selected.filter(id => ownHand.some(card => card.id === id));
    if (snapshot.phase !== "playing" || snapshot.currentPlayerId !== state.playerId) state.selected = [];

    $("setupScreen").hidden = true;
    $("lobbyScreen").hidden = snapshot.phase === "playing" || snapshot.phase === "roundEnd" || snapshot.phase === "gameOver";
    $("gameScreen").hidden = snapshot.phase === "waiting";
    $("newGameButton").textContent = "Leave room";
    renderLobby(snapshot);
    if (snapshot.phase === "waiting") {
      $("summaryModal").hidden = true;
      return;
    }
    const activity = $("activityLog");
    activity.replaceChildren();
    snapshot.activity.forEach(message => {
      const item = document.createElement("li");
      item.textContent = message;
      activity.append(item);
    });
    render();
    if (snapshot.phase === "roundEnd" || snapshot.phase === "gameOver") renderOnlineSummary(snapshot);
    else $("summaryModal").hidden = true;
  }

  function renderLobby(snapshot) {
    $("lobbyRoomCode").textContent = snapshot.code;
    const invite = new URL(window.location.href);
    invite.search = "";
    invite.searchParams.set("room", snapshot.code);
    $("inviteLink").value = invite.href;
    $("lobbyPlayerCount").textContent = `${snapshot.players.length} / ${snapshot.maxPlayers}`;
    const roster = $("lobbyPlayers");
    roster.replaceChildren();
    snapshot.players.forEach(player => {
      const row = document.createElement("li");
      const avatar = document.createElement("span");
      avatar.className = "avatar";
      avatar.textContent = player.name.slice(0, 1).toUpperCase();
      const name = document.createElement("span");
      name.textContent = `${player.name}${player.isHost ? " · host" : ""}`;
      const online = document.createElement("i");
      online.className = `online-indicator${player.online ? " online" : ""}`;
      online.setAttribute("aria-label", player.online ? "online" : "offline");
      row.append(avatar, name, online);
      roster.append(row);
    });
    const isHost = state.playerId === snapshot.hostId;
    $("lobbyStartButton").disabled = !isHost || snapshot.players.length < 2;
    $("lobbyStartButton").textContent = isHost ? "Start game" : "Waiting for host";
    if ($("lobbyStatus").textContent !== "Connecting to the host…") {
      $("lobbyStatus").textContent = snapshot.players.length < 2
        ? "Waiting for another player to join…"
        : (isHost ? "Ready when you are. You can start before every seat is filled." : "The host will start the game when everyone is ready.");
    }
  }

  function renderOnlineSummary(snapshot) {
    const summary = snapshot.summary;
    if (!summary) return;
    const rows = $("summaryRows");
    rows.replaceChildren();
    summary.rows.forEach(rowData => {
      const row = document.createElement("tr");
      if (rowData.playerId === summary.showerId) row.classList.add("highlight");
      const cells = [
        `${rowData.name}${rowData.playerId === summary.showerId ? " · show" : ""}`,
        rowData.hand.map(card => `${card.rank}${card.suit}`).join(" ") || "No cards",
        String(rowData.value),
        rowData.penalty ? String(rowData.penalty) : "—",
        String(rowData.roundScore),
        String(rowData.total)
      ];
      cells.forEach(value => {
        const cell = document.createElement("td");
        cell.textContent = value;
        row.append(cell);
      });
      rows.append(row);
    });
    const shower = summary.rows.find(row => row.playerId === summary.showerId);
    const playerName = shower ? shower.name : "A player";
    $("summaryEyebrow").textContent = `ROUND ${snapshot.round} COMPLETE`;
    $("summaryTitle").textContent = snapshot.phase === "gameOver"
      ? `${(summary.rows.find(row => row.total >= 150) || {}).name || "A player"} is out.`
      : (summary.successful ? "The count is in." : "The show missed.");
    $("summaryMessage").textContent = summary.automatic
      ? `${playerName} emptied their hand and showed automatically. ${summary.successful ? "A perfect low hand." : "A player tied or beat that hand."}`
      : `${playerName} showed with ${shower ? shower.value : 0} points. ${summary.successful ? "A perfect low hand." : "A lower hand or tie adds a 20-point penalty."}`;
    if (snapshot.phase === "gameOver") {
      const eliminated = summary.rows.find(row => row.total >= 150);
      $("summaryMessage").textContent = `${eliminated ? eliminated.name : playerName} reached 150 points. The game is over.`;
      $("nextRoundButton").hidden = true;
      $("playAgainButton").hidden = false;
    } else {
      const host = snapshot.players.find(player => player.id === snapshot.hostId);
      const isHost = state.playerId === snapshot.hostId;
      $("nextRoundButton").hidden = false;
      $("nextRoundButton").disabled = !isHost || state.actionPending;
      $("nextRoundButton").textContent = isHost ? "Next round →" : `Waiting for ${host ? host.name : "host"}…`;
      $("playAgainButton").hidden = true;
    }
    $("summaryModal").hidden = false;
  }

  function sendOnlineAction(action) {
    if (!state.online || state.actionPending) return;
    state.actionPending = true;
    if (state.isHost) {
      try {
        applyHostAction(state.playerId, action);
        publishHostState();
      } catch (error) {
        notify(error.message);
      } finally {
        state.actionPending = false;
        if (state.phase !== "setup") refreshHostView();
      }
      return;
    }
    if (!state.peerConnection || !state.peerConnection.open) {
      state.actionPending = false;
      notify("You are disconnected from the host. Reconnecting…");
      return;
    }
    render();
    state.peerConnection.send({ type: "action", playerId: state.playerId, action });
  }

  function leaveOnlineRoom() {
    if (!state.online) {
      state.phase = "setup";
      $("gameScreen").hidden = true;
      $("lobbyScreen").hidden = true;
      $("setupScreen").hidden = false;
      $("summaryModal").hidden = true;
      $("newGameButton").textContent = "New game";
      return;
    }
    const code = state.roomCode;
    if (state.peer && !state.peer.destroyed) state.peer.destroy();
    state.peer = null;
    state.peerConnection = null;
    state.peerConnections.clear();
    try {
      if (code) localStorage.removeItem(getRoomStorageKey(code));
    } catch (error) {
      notify(`Could not clear the saved room token: ${error.message}`);
    }
    state.online = false;
    state.isHost = false;
    state.onlineSnapshot = null;
    state.playerId = null;
    state.hostPeerId = null;
    state.roomCode = null;
    state.phase = "setup";
    state.actionPending = false;
    $("gameScreen").hidden = true;
    $("lobbyScreen").hidden = true;
    $("setupScreen").hidden = false;
    $("summaryModal").hidden = true;
    $("newGameButton").textContent = "New game";
    $("createRoomButton").disabled = false;
    $("joinRoomButton").disabled = false;
    const url = new URL(window.location.href);
    url.searchParams.delete("room");
    history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  }

  function tryRestoreRoomFromInvite() {
    const code = new URLSearchParams(window.location.search).get("room");
    if (!code) return;
    $("roomCodeInput").value = code.toUpperCase();
    const normalizedCode = code.toUpperCase();
    const saved = readSavedRoom(normalizedCode);
    if (saved?.token) {
      try {
        if (typeof Peer === "undefined") throw new Error("PeerJS did not load. Check your internet connection and reload.");
        connectGuest(normalizedCode, setupName(), saved.token);
      } catch (error) {
        notify(error.message);
      }
    }
  }

  function bindEvents() {
    $("startGameButton").addEventListener("click", startGame);
    $("createRoomButton").addEventListener("click", createOnlineRoom);
    $("joinRoomButton").addEventListener("click", joinOnlineRoom);
    $("roomCodeInput").addEventListener("input", event => {
      event.target.value = event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
    });
    $("newGameButton").addEventListener("click", () => {
      leaveOnlineRoom();
    });
    $("lobbyStartButton").addEventListener("click", () => sendOnlineAction({ type: "start" }));
    $("lobbyLeaveButton").addEventListener("click", leaveOnlineRoom);
    $("copyInviteButton").addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText($("inviteLink").value);
        notify("Invite link copied.");
      } catch {
        $("inviteLink").select();
        notify("Select and copy the invite link to share it.");
      }
    });
    $("drawButton").addEventListener("click", drawForHuman);
    $("drawPile").addEventListener("click", drawForHuman);
    $("takeDiscardButton").addEventListener("click", takeDiscardForHuman);
    $("playButton").addEventListener("click", playSelected);
    $("showButton").addEventListener("click", show);
    $("cancelButton").addEventListener("click", () => { state.selected = []; render(); });
    $("nextRoundButton").addEventListener("click", () => {
      if (state.online) sendOnlineAction({ type: "nextRound" });
      else {
        state.round++;
        beginRound();
      }
    });
    $("playAgainButton").addEventListener("click", () => {
      leaveOnlineRoom();
    });
    tryRestoreRoomFromInvite();
  }

  if (typeof document !== "undefined") {
    bindEvents();
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = {
      cardPoints, isSequence, classifyPlay, playMatchesTop, makeDeck, shuffle,
      isOrderedSequence, getHandValue, calculateShowOutcome, firstEliminatedPlayer, findFreePlay
    };
  }
})();
