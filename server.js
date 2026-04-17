const express = require("express");
const http = require("http");
const path = require("path");
const { Server } = require("socket.io");

const PORT = process.env.PORT || 3000;
const ROOM_CODE_LENGTH = 5;
const MAX_PLAYERS = 2;
const MAX_BALLS = 6;
const MIN_CHOICE = 1;
const MAX_CHOICE = 6;

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: "*",
  },
});

const rooms = new Map();

app.use(express.static(path.join(__dirname, "public")));

app.get("/", (_req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.get("/health", (_req, res) => {
  res.json({ ok: true, game: "Vyom's Cricket Turf" });
});

app.get("*", (req, res, next) => {
  if (req.path.startsWith("/socket.io")) {
    next();
    return;
  }

  res.sendFile(path.join(__dirname, "public", "index.html"));
});

function makeRoomCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";

  for (let index = 0; index < ROOM_CODE_LENGTH; index += 1) {
    code += alphabet[Math.floor(Math.random() * alphabet.length)];
  }

  return code;
}

function createUniqueRoomCode() {
  let code = makeRoomCode();

  while (rooms.has(code)) {
    code = makeRoomCode();
  }

  return code;
}

function getRoomForSocket(socket) {
  const { roomCode } = socket.data;

  if (!roomCode) {
    return null;
  }

  return rooms.get(roomCode) || null;
}

function getPlayer(room, socketId) {
  return room.players.find((player) => player.id === socketId) || null;
}

function otherPlayerId(room, playerId) {
  const otherPlayer = room.players.find((player) => player.id !== playerId);
  return otherPlayer ? otherPlayer.id : null;
}

function publicPlayers(room) {
  return room.players.map((player) => ({
    id: player.id,
    label: player.label,
    connected: player.connected,
  }));
}

function startToss(room, callerId) {
  room.status = "toss";
  room.match = null;
  room.inningsNumber = 0;
  room.inningsScores = [];
  room.choices = {};
  room.rematchRequests = new Set();
  room.lastDelivery = null;
  room.winnerId = null;
  room.toss = {
    phase: "call",
    callerId,
    call: null,
    result: null,
    winnerId: null,
    decision: null,
    spinId: (room.toss?.spinId || 0) + 1,
  };
}

function startMatch(room, firstBatterId) {
  const firstBowlerId = otherPlayerId(room, firstBatterId);

  room.status = "playing";
  room.initialBatterId = firstBatterId;
  room.initialBowlerId = firstBowlerId;
  room.inningsNumber = 1;
  room.inningsScores = [];
  room.rematchRequests = new Set();
  room.choices = {};
  room.lastDelivery = null;
  room.winnerId = null;
  room.eventCounter = (room.eventCounter || 0) + 1;
  room.toss = {
    ...room.toss,
    phase: "complete",
    decision: firstBatterId === room.toss?.winnerId ? "bat" : "bowl",
  };
  room.match = {
    battingId: firstBatterId,
    bowlingId: firstBowlerId,
    score: 0,
    balls: 0,
    isOut: false,
    target: null,
  };
}

function startNextInnings(room) {
  const firstInningsScore = room.match.score;

  room.inningsScores.push({
    battingId: room.match.battingId,
    score: firstInningsScore,
    balls: room.match.balls,
    isOut: room.match.isOut,
  });
  room.inningsNumber = 2;
  room.choices = {};
  room.match = {
    battingId: room.initialBowlerId,
    bowlingId: room.initialBatterId,
    score: 0,
    balls: 0,
    isOut: false,
    target: firstInningsScore + 1,
  };
}

function finishMatch(room, winnerId) {
  room.status = "finished";
  room.winnerId = winnerId;
  room.choices = {};
  room.inningsScores.push({
    battingId: room.match.battingId,
    score: room.match.score,
    balls: room.match.balls,
    isOut: room.match.isOut,
  });
}

function decideSecondInnings(room) {
  const firstScore = room.inningsScores[0].score;
  const chasingScore = room.match.score;

  if (chasingScore >= room.match.target) {
    finishMatch(room, room.match.battingId);
    return true;
  }

  if (room.match.isOut || room.match.balls >= MAX_BALLS) {
    if (chasingScore === firstScore) {
      finishMatch(room, null);
    } else {
      finishMatch(room, room.match.bowlingId);
    }

    return true;
  }

  return false;
}

function processDelivery(room) {
  const { battingId, bowlingId } = room.match;
  const batterChoice = room.choices[battingId];
  const bowlerChoice = room.choices[bowlingId];
  const out = batterChoice === bowlerChoice;
  const runs = out ? 0 : batterChoice;

  room.match.balls += 1;
  room.match.score += runs;
  room.match.isOut = out;
  room.choices = {};
  room.eventCounter = (room.eventCounter || 0) + 1;
  room.lastDelivery = {
    id: room.eventCounter,
    batterChoice,
    bowlerChoice,
    runs,
    out,
    text: out
      ? `Out on ${batterChoice}. The bowler matched the batter.`
      : `${runs} run${runs === 1 ? "" : "s"} added.`,
  };

  if (room.inningsNumber === 1 && (out || room.match.balls >= MAX_BALLS)) {
    startNextInnings(room);
    return;
  }

  if (room.inningsNumber === 2) {
    decideSecondInnings(room);
  }
}

function makeStateFor(room, socketId) {
  const you = getPlayer(room, socketId);
  const match = room.match
    ? {
        ...room.match,
        battingLabel: getPlayer(room, room.match.battingId)?.label,
        bowlingLabel: getPlayer(room, room.match.bowlingId)?.label,
      }
    : null;

  return {
    roomCode: room.code,
    status: room.status,
    players: publicPlayers(room),
    you: you ? { id: you.id, label: you.label } : null,
    match,
    inningsNumber: room.inningsNumber,
    inningsScores: room.inningsScores,
    lastDelivery: room.lastDelivery,
    winnerId: room.winnerId,
    toss: room.toss,
    choicesLocked: Object.keys(room.choices),
    yourChoiceLocked: Boolean(room.choices[socketId]),
    rematchRequests: Array.from(room.rematchRequests),
    maxBalls: MAX_BALLS,
  };
}

function emitRoomState(room) {
  for (const player of room.players) {
    io.to(player.id).emit("room:state", makeStateFor(room, player.id));
  }
}

function getAck(args) {
  return args.find((arg) => typeof arg === "function");
}

function removeRoomIfEmpty(room) {
  const hasConnectedPlayer = room.players.some((player) => player.connected);

  if (!hasConnectedPlayer) {
    rooms.delete(room.code);
  }
}

io.on("connection", (socket) => {
  socket.on("room:create", (...args) => {
    const ack = getAck(args);
    const code = createUniqueRoomCode();
    const room = {
      code,
      status: "waiting",
      players: [{ id: socket.id, label: "Player 1", connected: true }],
      eventCounter: 0,
      match: null,
      inningsNumber: 0,
      inningsScores: [],
      choices: {},
      rematchRequests: new Set(),
      lastDelivery: null,
      winnerId: null,
      initialBatterId: null,
      initialBowlerId: null,
      toss: null,
    };

    rooms.set(code, room);
    socket.data.roomCode = code;
    socket.join(code);

    ack?.({ ok: true, roomCode: code, playerLabel: "Player 1" });
    emitRoomState(room);
  });

  socket.on("room:join", (roomCode, ack) => {
    const code = String(roomCode || "").trim().toUpperCase();
    const room = rooms.get(code);

    if (!room) {
      ack?.({ ok: false, error: "Room not found." });
      return;
    }

    if (room.players.length >= MAX_PLAYERS) {
      ack?.({ ok: false, error: "Room is already full." });
      return;
    }

    room.players.push({ id: socket.id, label: "Player 2", connected: true });
    socket.data.roomCode = code;
    socket.join(code);
    startToss(room, room.players[0].id);

    ack?.({ ok: true, roomCode: code, playerLabel: "Player 2" });
    emitRoomState(room);
  });

  socket.on("game:tossCall", (call, ack) => {
    const room = getRoomForSocket(socket);
    const player = room ? getPlayer(room, socket.id) : null;
    const normalizedCall = String(call || "").trim().toLowerCase();

    if (!room || !player || room.status !== "toss" || room.toss?.phase !== "call") {
      ack?.({ ok: false, error: "The toss is not ready." });
      return;
    }

    if (room.toss.callerId !== socket.id) {
      ack?.({ ok: false, error: "The other player is calling the toss." });
      return;
    }

    if (!["heads", "tails"].includes(normalizedCall)) {
      ack?.({ ok: false, error: "Call heads or tails." });
      return;
    }

    const result = Math.random() < 0.5 ? "heads" : "tails";
    const winnerId =
      normalizedCall === result ? socket.id : otherPlayerId(room, socket.id);

    room.toss = {
      ...room.toss,
      phase: "decide",
      call: normalizedCall,
      result,
      winnerId,
    };

    ack?.({ ok: true });
    emitRoomState(room);
  });

  socket.on("game:tossDecision", (decision, ack) => {
    const room = getRoomForSocket(socket);
    const player = room ? getPlayer(room, socket.id) : null;
    const normalizedDecision = String(decision || "").trim().toLowerCase();

    if (!room || !player || room.status !== "toss" || room.toss?.phase !== "decide") {
      ack?.({ ok: false, error: "The toss decision is not ready." });
      return;
    }

    if (room.toss.winnerId !== socket.id) {
      ack?.({ ok: false, error: "The toss winner must choose." });
      return;
    }

    if (!["bat", "bowl"].includes(normalizedDecision)) {
      ack?.({ ok: false, error: "Choose bat or bowl." });
      return;
    }

    const firstBatterId =
      normalizedDecision === "bat" ? socket.id : otherPlayerId(room, socket.id);

    startMatch(room, firstBatterId);
    room.toss.decision = normalizedDecision;

    ack?.({ ok: true });
    emitRoomState(room);
  });

  socket.on("game:choose", (choice, ack) => {
    const room = getRoomForSocket(socket);
    const player = room ? getPlayer(room, socket.id) : null;
    const value = Number(choice);

    if (!room || !player || !room.match || room.status !== "playing") {
      ack?.({ ok: false, error: "The match is not ready." });
      return;
    }

    if (!Number.isInteger(value) || value < MIN_CHOICE || value > MAX_CHOICE) {
      ack?.({ ok: false, error: "Choose a number from 1 to 6." });
      return;
    }

    if (room.choices[socket.id]) {
      ack?.({ ok: false, error: "You already locked a number for this ball." });
      return;
    }

    room.choices[socket.id] = value;

    if (room.choices[room.match.battingId] && room.choices[room.match.bowlingId]) {
      processDelivery(room);
    }

    ack?.({ ok: true });
    emitRoomState(room);
  });

  socket.on("game:rematch", (...args) => {
    const ack = getAck(args);
    const room = getRoomForSocket(socket);
    const player = room ? getPlayer(room, socket.id) : null;

    if (!room || !player || room.status !== "finished") {
      ack?.({ ok: false, error: "Rematch is available after the match ends." });
      return;
    }

    room.rematchRequests.add(socket.id);

    if (room.rematchRequests.size === MAX_PLAYERS) {
      const nextCallerId = room.toss?.callerId
        ? otherPlayerId(room, room.toss.callerId)
        : room.initialBowlerId || room.players[0].id;
      startToss(room, nextCallerId);
    }

    ack?.({ ok: true });
    emitRoomState(room);
  });

  socket.on("disconnect", () => {
    const room = getRoomForSocket(socket);

    if (!room) {
      return;
    }

    const player = getPlayer(room, socket.id);

    if (player) {
      player.connected = false;
    }

    if (room.status === "waiting") {
      rooms.delete(room.code);
      return;
    }

    emitRoomState(room);
    setTimeout(() => removeRoomIfEmpty(room), 15000);
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Vyom's Cricket Turf running on port ${PORT}`);
});
