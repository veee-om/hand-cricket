const socket = io();

const elements = {
  lobbyPanel: document.getElementById("lobby-panel"),
  tossPage: document.getElementById("toss-page"),
  gamePanel: document.getElementById("game-panel"),
  createRoom: document.getElementById("create-room"),
  joinRoom: document.getElementById("join-room"),
  hostName: document.getElementById("host-name"),
  guestName: document.getElementById("guest-name"),
  oversInput: document.getElementById("overs-input"),
  wicketsInput: document.getElementById("wickets-input"),
  roomCodeInput: document.getElementById("room-code-input"),
  roomCode: document.getElementById("room-code"),
  tossRoomCode: document.getElementById("toss-room-code"),
  youLabel: document.getElementById("you-label"),
  tossYouLabel: document.getElementById("toss-you-label"),
  statusCopy: document.getElementById("status-copy"),
  inningsTitle: document.getElementById("innings-title"),
  roleCopy: document.getElementById("role-copy"),
  scoreText: document.getElementById("score-text"),
  ballsText: document.getElementById("balls-text"),
  targetText: document.getElementById("target-text"),
  messageBanner: document.getElementById("message-banner"),
  numberButtons: Array.from(document.querySelectorAll(".number-button")),
  tossPanel: document.getElementById("toss-panel"),
  tossTitle: document.getElementById("toss-title"),
  tossCopy: document.getElementById("toss-copy"),
  tossCallActions: document.getElementById("toss-call-actions"),
  tossDecisionActions: document.getElementById("toss-decision-actions"),
  tossCallButtons: Array.from(document.querySelectorAll("[data-toss-call]")),
  tossDecisionButtons: Array.from(document.querySelectorAll("[data-toss-decision]")),
  playersList: document.getElementById("players-list"),
  lastBallTitle: document.getElementById("last-ball-title"),
  lastBallCopy: document.getElementById("last-ball-copy"),
  inningsList: document.getElementById("innings-list"),
  rematchButton: document.getElementById("rematch-button"),
  eventModal: document.getElementById("event-modal"),
  eventCard: document.getElementById("event-card"),
  eventAnimation: document.getElementById("event-animation"),
  eventKicker: document.getElementById("event-kicker"),
  eventTitle: document.getElementById("event-title"),
  eventCopy: document.getElementById("event-copy"),
  eventClose: document.getElementById("event-close"),
};

let latestState = null;
let lastBallPopupId = null;
let lastMatchPopupKey = null;
let lastTossPopupKey = null;
let activeModal = null;
const modalQueue = [];

function setMessage(message, tone = "") {
  elements.messageBanner.textContent = message;
  elements.messageBanner.className = `message-banner${tone ? ` ${tone}` : ""}`;

  if (elements.gamePanel.hidden) {
    elements.statusCopy.textContent = message;
  }
}

function setLobbyReady(isReady) {
  elements.createRoom.disabled = !isReady;
  elements.joinRoom.disabled = !isReady;
  elements.roomCodeInput.disabled = !isReady;
  elements.hostName.disabled = !isReady;
  elements.guestName.disabled = !isReady;
  elements.oversInput.disabled = !isReady;
  elements.wicketsInput.disabled = !isReady;
}

function emitWithAck(eventName, payload, fallbackError) {
  socket.emit(eventName, payload, (response) => {
    if (!response?.ok) {
      setMessage(response?.error || fallbackError, "error");
    }
  });
}

function enqueueModal(modal) {
  if (activeModal) {
    modalQueue.push(modal);
    return;
  }

  showModal(modal);
}

function showModal(modal) {
  activeModal = modal;
  elements.eventKicker.textContent = modal.kicker;
  elements.eventTitle.textContent = modal.title;
  elements.eventCopy.textContent = modal.copy;
  elements.eventClose.textContent = modal.buttonText || "Continue";
  elements.eventAnimation.className = `event-animation ${modal.animation || ""}`;
  elements.eventModal.hidden = false;
}

function closeModal() {
  elements.eventModal.hidden = true;
  activeModal = null;

  const nextModal = modalQueue.shift();

  if (nextModal) {
    window.setTimeout(() => showModal(nextModal), 120);
  }
}

function playerLabel(state, playerId) {
  return state.players.find((player) => player.id === playerId)?.label || "Player";
}

function isMyTurnToChoose(state) {
  return (
    state.status === "playing" &&
    state.match &&
    !state.yourChoiceLocked &&
    (state.match.battingId === state.you?.id || state.match.bowlingId === state.you?.id)
  );
}

function renderPlayers(state) {
  elements.playersList.innerHTML = state.players
    .map((player) => {
      const role =
        state.status === "toss" && state.toss?.callerId === player.id
          ? "Calling"
          : state.status === "toss" && state.toss?.winnerId === player.id
            ? "Toss won"
            : state.match?.battingId === player.id
          ? "Batting"
          : state.match?.bowlingId === player.id
            ? "Bowling"
            : "Waiting";
      const ready = state.choicesLocked.includes(player.id) ? "Locked" : role;

      return `<li><span>${player.label}${player.id === state.you?.id ? " (You)" : ""}</span><span class="pill">${player.connected ? ready : "Offline"}</span></li>`;
    })
    .join("");
}

function renderInnings(state) {
  if (state.status === "toss") {
    elements.inningsList.innerHTML = '<li><span>Toss</span><span>In progress</span></li>';
    return;
  }

  if (!state.inningsScores.length) {
    elements.inningsList.innerHTML = '<li><span>First innings</span><span>In play</span></li>';
    return;
  }

  elements.inningsList.innerHTML = state.inningsScores
    .map((innings, index) => {
      const label = `${index === 0 ? "First" : "Second"} innings`;
      const batter = playerLabel(state, innings.battingId);

      return `<li><span>${label}: ${batter}</span><span>${innings.score}/${innings.wickets} (${innings.balls})</span></li>`;
    })
    .join("");
}

function renderLastDelivery(state) {
  const delivery = state.lastDelivery;

  if (!delivery) {
    elements.lastBallTitle.textContent = "No ball yet";
    elements.lastBallCopy.textContent =
      "Both players pick secretly. If the numbers match, the batter is out.";
    return;
  }

  if (delivery.batterChoice === null) {
    elements.lastBallTitle.textContent = "Innings break";
    elements.lastBallCopy.textContent = delivery.text;
    return;
  }

  elements.lastBallTitle.textContent = delivery.out ? "Wicket" : `${delivery.runs} runs`;
  elements.lastBallCopy.textContent = `Batter chose ${delivery.batterChoice}, bowler chose ${delivery.bowlerChoice}. ${delivery.text}`;
}

function renderMatch(state) {
  const match = state.match;

  if (!match) {
    elements.inningsTitle.textContent =
      state.status === "toss" ? "Toss before the first ball" : "Waiting for Player 2";
    elements.roleCopy.textContent =
      state.status === "toss"
        ? "Call the coin, then the toss winner chooses to bat or bowl."
        : "Share the room code so the second player can join.";
    elements.scoreText.textContent = "0 / 0";
    elements.ballsText.textContent = `0 / ${state.maxBalls}`;
    elements.targetText.textContent = "Set first";
    return;
  }

  const isBatting = match.battingId === state.you?.id;
  const isBowling = match.bowlingId === state.you?.id;
  const battingLabel = playerLabel(state, match.battingId);
  const bowlingLabel = playerLabel(state, match.bowlingId);
  const waitingFor = state.players
    .filter((player) => !state.choicesLocked.includes(player.id))
    .map((player) => player.label);

  elements.inningsTitle.textContent =
    state.status === "finished"
      ? state.winnerId
        ? `${playerLabel(state, state.winnerId)} wins`
        : "Match tied"
      : `Innings ${state.inningsNumber}: ${battingLabel} batting`;
  elements.roleCopy.textContent = isBatting
    ? "You are batting. Pick runs from 1 to 6."
    : isBowling
      ? "You are bowling. Match the batter's number to take the wicket."
      : `${battingLabel} is batting against ${bowlingLabel}.`;
  elements.scoreText.textContent = `${match.score} / ${match.wickets}`;
  elements.ballsText.textContent = `${match.balls} / ${state.maxBalls}`;
  elements.targetText.textContent = match.target ? String(match.target) : "Set first";

  if (state.status === "playing" && state.yourChoiceLocked) {
    setMessage("Number locked. Waiting for the other player.");
  } else if (state.status === "playing" && waitingFor.length) {
    setMessage(`Waiting for ${waitingFor.join(" and ")}.`);
  }
}

function renderToss(state) {
  const toss = state.toss;
  const isToss = state.status === "toss" && toss;
  const isCaller = toss?.callerId === state.you?.id;
  const isWinner = toss?.winnerId === state.you?.id;

  if (!isToss) {
    return;
  }

  if (toss.phase === "call") {
    elements.tossTitle.textContent = `${playerLabel(state, toss.callerId)} calls the toss`;
    elements.tossCopy.textContent = isCaller
      ? "Choose heads or tails."
      : "Waiting for the other player to call heads or tails.";
    elements.tossCallActions.hidden = false;
    elements.tossDecisionActions.hidden = true;

    for (const button of elements.tossCallButtons) {
      button.disabled = !isCaller;
    }
  } else {
    const winner = playerLabel(state, toss.winnerId);
    elements.tossTitle.textContent = `${winner} won the toss`;
    elements.tossCopy.textContent = isWinner
      ? `It landed on ${toss.result}. Choose your first innings role.`
      : `It landed on ${toss.result}. Waiting for ${winner} to choose.`;
    elements.tossCallActions.hidden = true;
    elements.tossDecisionActions.hidden = false;

    for (const button of elements.tossDecisionButtons) {
      button.disabled = !isWinner;
    }
  }
}

function renderRematch(state) {
  const hasRequested = state.rematchRequests.includes(state.you?.id);
  const requests = state.rematchRequests.length;

  elements.rematchButton.hidden = state.status !== "finished";
  elements.rematchButton.disabled = hasRequested;
  elements.rematchButton.textContent = hasRequested
    ? `Rematch requested (${requests}/2)`
    : "Request Rematch";
}

function renderChoices(state) {
  const canChoose = isMyTurnToChoose(state);

  for (const button of elements.numberButtons) {
    const isSelected = Number(button.dataset.choice) === state.yourChoice;

    button.disabled = !canChoose;
    button.classList.toggle("locked", isSelected);
  }
}

function maybeShowTossPopup(state) {
  const toss = state.toss;

  if (state.status !== "toss" || !toss?.result) {
    return;
  }

  const popupKey = `${toss.spinId}:${toss.result}:${toss.winnerId}`;

  if (lastTossPopupKey === popupKey) {
    return;
  }

  lastTossPopupKey = popupKey;
  enqueueModal({
    kicker: "Toss Result",
    title: `${toss.result.toUpperCase()} wins`,
    copy: `${playerLabel(state, toss.winnerId)} won the toss and will choose to bat or bowl.`,
    animation: "coin-flip",
  });
}

function maybeShowBallPopup(state) {
  const delivery = state.lastDelivery;

  if (!delivery?.id || lastBallPopupId === delivery.id) {
    return;
  }

  lastBallPopupId = delivery.id;

  enqueueModal({
    kicker: `Ball ${state.match?.balls || delivery.id}`,
    title: delivery.out ? "Out!" : `${delivery.runs} run${delivery.runs === 1 ? "" : "s"}`,
    copy: `Batter picked ${delivery.batterChoice}. Bowler picked ${delivery.bowlerChoice}. ${delivery.text}`,
    animation: delivery.out ? "wicket-burst" : "run-sweep",
  });
}

function maybeShowMatchPopup(state) {
  if (state.status !== "finished") {
    return;
  }

  const popupKey = `${state.roomCode}:${state.inningsScores.length}:${state.winnerId || "tie"}`;

  if (lastMatchPopupKey === popupKey) {
    return;
  }

  lastMatchPopupKey = popupKey;
  enqueueModal({
    kicker: "Match Result",
    title: state.winnerId ? `${playerLabel(state, state.winnerId)} wins` : "Match tied",
    copy: state.winnerId
      ? "A sharp innings sealed the turf."
      : "Nothing split the two players today.",
    animation: state.winnerId ? "trophy-pop" : "coin-flip",
    buttonText: "Nice",
  });
}

function render(state) {
  latestState = state;
  elements.lobbyPanel.hidden = true;
  elements.tossPage.hidden = state.status !== "toss";
  elements.gamePanel.hidden = state.status === "toss";
  elements.roomCode.textContent = state.roomCode;
  elements.tossRoomCode.textContent = state.roomCode;
  elements.youLabel.textContent = state.you?.label || "Spectator";
  elements.tossYouLabel.textContent = state.you?.label || "Spectator";
  elements.statusCopy.textContent =
    state.status === "waiting"
      ? "Room created. Share the code with Player 2."
      : state.status === "finished"
        ? "Match complete. Request a rematch to toss again."
        : state.status === "toss"
          ? "The toss is on. Winner chooses bat or bowl."
        : "Both players are in. Lock your number each ball.";

  renderPlayers(state);
  renderMatch(state);
  renderToss(state);
  renderLastDelivery(state);
  renderInnings(state);
  renderChoices(state);
  renderRematch(state);
  maybeShowTossPopup(state);
  maybeShowBallPopup(state);
  maybeShowMatchPopup(state);
}

elements.createRoom.addEventListener("click", () => {
  const payload = {
    playerName: elements.hostName.value,
    settings: {
      overs: Number(elements.oversInput.value),
      wickets: Number(elements.wicketsInput.value),
    },
  };

  socket.emit("room:create", payload, (response) => {
    if (!response?.ok) {
      setMessage(response?.error || "Could not create a room.", "error");
    }
  });
});

elements.joinRoom.addEventListener("click", () => {
  const roomCode = elements.roomCodeInput.value.trim();

  if (!roomCode) {
    setMessage("Enter a room code first.", "error");
    return;
  }

  emitWithAck(
    "room:join",
    {
      roomCode,
      playerName: elements.guestName.value,
    },
    "Could not join that room."
  );
});

elements.roomCodeInput.addEventListener("input", () => {
  elements.roomCodeInput.value = elements.roomCodeInput.value.toUpperCase();
});

elements.roomCodeInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    elements.joinRoom.click();
  }
});

elements.roomCode.addEventListener("click", async () => {
  if (!latestState?.roomCode || !navigator.clipboard) {
    return;
  }

  await navigator.clipboard.writeText(latestState.roomCode);
  setMessage("Room code copied.");
});

elements.tossRoomCode.addEventListener("click", async () => {
  if (!latestState?.roomCode || !navigator.clipboard) {
    return;
  }

  await navigator.clipboard.writeText(latestState.roomCode);
  elements.statusCopy.textContent = "Room code copied.";
});

for (const button of elements.numberButtons) {
  button.addEventListener("click", () => {
    emitWithAck("game:choose", Number(button.dataset.choice), "Could not lock that number.");
  });
}

for (const button of elements.tossCallButtons) {
  button.addEventListener("click", () => {
    emitWithAck("game:tossCall", button.dataset.tossCall, "Could not call the toss.");
  });
}

for (const button of elements.tossDecisionButtons) {
  button.addEventListener("click", () => {
    emitWithAck(
      "game:tossDecision",
      button.dataset.tossDecision,
      "Could not choose your toss decision."
    );
  });
}

elements.rematchButton.addEventListener("click", () => {
  emitWithAck("game:rematch", null, "Could not request a rematch.");
});

elements.eventClose.addEventListener("click", closeModal);

setLobbyReady(false);
elements.statusCopy.textContent = "Connecting to the turf server...";

socket.on("connect", () => {
  setLobbyReady(true);

  if (!latestState) {
    elements.statusCopy.textContent =
      "Create a room, share the code, and swing with numbers 1 to 6.";
  }
});

socket.on("connect_error", () => {
  setLobbyReady(false);
  elements.statusCopy.textContent =
    "The turf server is not reachable. Start the backend with npm start, then open http://localhost:3000.";
});

socket.on("room:state", render);

socket.on("disconnect", () => {
  setLobbyReady(false);

  if (latestState) {
    setMessage("Disconnected from the turf. Refresh to rejoin.", "error");
  } else {
    elements.statusCopy.textContent =
      "Disconnected from the turf server. Start the backend and refresh.";
  }
});
