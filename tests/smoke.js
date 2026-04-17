const { io } = require("socket.io-client");

const SERVER_URL = process.env.SMOKE_URL || "http://localhost:3000";
const TIMEOUT_MS = 7000;

const host = io(SERVER_URL, {
  reconnection: false,
  timeout: 2500,
});
const guest = io(SERVER_URL, {
  reconnection: false,
  timeout: 2500,
});

let timeout;
let hostState = null;
let guestState = null;

host.on("room:state", (state) => {
  hostState = state;
});

guest.on("room:state", (state) => {
  guestState = state;
});

function closeAll() {
  clearTimeout(timeout);
  host.close();
  guest.close();
}

function fail(message) {
  closeAll();
  console.error(message);
  process.exit(1);
}

function emitAck(socket, eventName, payload) {
  return new Promise((resolve, reject) => {
    const callback = (error, response) => {
      if (error) {
        reject(error);
        return;
      }

      if (!response?.ok) {
        reject(new Error(response?.error || `${eventName} failed`));
        return;
      }

      resolve(response);
    };

    if (payload === undefined) {
      socket.timeout(2500).emit(eventName, callback);
    } else {
      socket.timeout(2500).emit(eventName, payload, callback);
    }
  });
}

function waitForConnect(socket, label) {
  return new Promise((resolve, reject) => {
    if (socket.connected) {
      resolve();
      return;
    }

    socket.once("connect", resolve);
    socket.once("connect_error", (error) => {
      reject(new Error(`${label} connection failed: ${error.message}`));
    });
  });
}

function waitForState(socket, getCurrentState, predicate, label) {
  return new Promise((resolve, reject) => {
    const currentState = getCurrentState();

    if (currentState && predicate(currentState)) {
      resolve(currentState);
      return;
    }

    const timer = setTimeout(() => {
      socket.off("room:state", onState);
      reject(new Error(`Timed out waiting for ${label}.`));
    }, 2500);

    function onState(state) {
      if (!predicate(state)) {
        return;
      }

      clearTimeout(timer);
      socket.off("room:state", onState);
      resolve(state);
    }

    socket.on("room:state", onState);
  });
}

async function run() {
  timeout = setTimeout(() => fail("Smoke test timed out."), TIMEOUT_MS);

  await Promise.all([waitForConnect(host, "Host"), waitForConnect(guest, "Guest")]);
  const created = await emitAck(host, "room:create", {
    playerName: "Vyom",
    settings: {
      overs: 1,
      wickets: 1,
    },
  });
  await emitAck(guest, "room:join", {
    roomCode: created.roomCode,
    playerName: "Friend",
  });
  let state = await waitForState(host, () => hostState, (roomState) => roomState.status === "toss", "toss");
  const caller = state.toss.callerId === state.you.id ? host : guest;
  await emitAck(caller, "game:tossCall", "heads");
  state = await waitForState(
    host,
    () => hostState,
    (roomState) => roomState.toss?.phase === "decide",
    "toss result"
  );
  const decider = state.toss.winnerId === state.you.id ? host : guest;
  await emitAck(decider, "game:tossDecision", "bat");
  await waitForState(
    host,
    () => hostState,
    (roomState) => roomState.status === "playing",
    "match start"
  );
  await emitAck(host, "game:choose", 2);
  await emitAck(guest, "game:choose", 2);
  await waitForState(
    host,
    () => hostState,
    (roomState) => roomState.inningsNumber === 2,
    "second innings"
  );
  await emitAck(host, "game:choose", 3);
  await emitAck(guest, "game:choose", 3);
  await waitForState(
    host,
    () => hostState,
    (roomState) => roomState.status === "finished",
    "match result"
  );
  await Promise.all([
    emitAck(host, "game:rematch"),
    emitAck(guest, "game:rematch"),
  ]);
  await waitForState(
    host,
    () => hostState,
    (roomState) => roomState.status === "toss",
    "rematch toss"
  );

  closeAll();
  console.log(`Smoke test passed. Room ${created.roomCode} created, played, and reached rematch toss.`);
}

run().catch((error) => fail(error.message));
