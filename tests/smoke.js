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

async function run() {
  timeout = setTimeout(() => fail("Smoke test timed out."), TIMEOUT_MS);

  await Promise.all([waitForConnect(host, "Host"), waitForConnect(guest, "Guest")]);
  const created = await emitAck(host, "room:create");
  await emitAck(guest, "room:join", created.roomCode);
  await emitAck(host, "game:choose", 2);
  await emitAck(guest, "game:choose", 3);

  closeAll();
  console.log(`Smoke test passed. Room ${created.roomCode} created, joined, and played one ball.`);
}

run().catch((error) => fail(error.message));
