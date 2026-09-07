import { WS_API_URL_ENDPOINT } from '../../config';

const RECONNECT_BASE_MS = 1000;
const RECONNECT_MAX_MS = 30000;
const HEARTBEAT_MS = 30000;
// Matches the pair registered with setWebSocketAutoResponse on the server.
const PING = 'ping';
const PONG = 'pong';

let socket = null;
let reconnectTimer = null;
let heartbeatTimer = null;
let reconnectAttempt = 0;

// Exponential backoff with full jitter. Without the random factor every client
// of a Worker that restarted would come back in lockstep and hammer it on the
// same schedule; jitter spreads the retries out.
function reconnectDelay() {
  const ceiling = Math.min(RECONNECT_BASE_MS * 2 ** reconnectAttempt, RECONNECT_MAX_MS);
  return Math.random() * ceiling;
}

// One connection for every live stream. `onFrame` receives the parsed frame;
// routing it to a feature is the caller's business.
export function connect(onFrame) {
  if (socket) {
    return;
  }

  socket = new WebSocket(WS_API_URL_ENDPOINT);

  socket.onopen = () => {
    reconnectAttempt = 0;
    // The server answers 'ping' from the edge without waking anything, so this
    // holds the connection open through proxy idle timeouts for free.
    heartbeatTimer = setInterval(() => socket.send(PING), HEARTBEAT_MS);
  };

  socket.onmessage = (message) => {
    // The heartbeat reply is a bare string, not a frame.
    if (message.data === PONG) {
      return;
    }

    try {
      onFrame(JSON.parse(message.data));
    } catch (err) {
      console.error('Malformed socket frame', err);
    }
  };

  socket.onclose = () => {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
    socket = null;
    reconnectTimer = setTimeout(() => connect(onFrame), reconnectDelay());
    reconnectAttempt += 1;
  };
}

export function disconnect() {
  clearTimeout(reconnectTimer);
  clearInterval(heartbeatTimer);
  reconnectTimer = null;
  heartbeatTimer = null;
  if (socket) {
    // Drop the handler first so onclose does not schedule a reconnect.
    socket.onclose = null;
    socket.close();
    socket = null;
  }
}
