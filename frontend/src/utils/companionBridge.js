/**
 * Secure WebSocket bridge to the optional VertexRecord Electron Desktop Companion
 * running on 127.0.0.1:47821.
 * Features:
 * - Quiet when the optional companion is not running (no infinite retry spam)
 * - Exponential backoff reconnection (1s -> 15s cap) only if a session was previously active
 * - Per-connection session token validation
 * - Duplicate state payload suppression
 */

const ALLOWED_COMMANDS = new Set(["toggle_pause", "save_till_now", "screenshot", "toggle_camera", "stop"]);
const MAX_RETRIES_AFTER_DISCONNECT = 3;

let companionUnavailable = false;

export function connectCompanionBridge({ onCommand, onStatusChange }) {
  let ws = null;
  let closed = false;
  let retryTimer = null;
  let retryDelay = 1000;
  let retryCount = 0;
  let everConnected = false;
  let sessionToken = null;
  let lastState = null;
  let lastSentJson = "";

  const connect = () => {
    if (closed || companionUnavailable) {
      onStatusChange?.(false);
      return;
    }
    try {
      ws = new WebSocket("ws://127.0.0.1:47821");
    } catch {
      onStatusChange?.(false);
      if (!everConnected) {
        companionUnavailable = true;
        return;
      }
      if (retryCount < MAX_RETRIES_AFTER_DISCONNECT) {
        retryCount += 1;
        retryTimer = setTimeout(connect, retryDelay);
        retryDelay = Math.min(15000, retryDelay * 2);
      }
      return;
    }

    ws.onopen = () => {
      if (closed) return;
      everConnected = true;
      companionUnavailable = false;
      retryDelay = 1000;
      retryCount = 0;
      lastSentJson = "";
      onStatusChange?.(true);
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg?.type === "hello" && typeof msg.sessionToken === "string") {
          sessionToken = msg.sessionToken;
          if (lastState) {
            const payload = JSON.stringify({ type: "state", sessionToken, ...lastState });
            lastSentJson = payload;
            ws.send(payload);
          }
          return;
        }
        if (
          msg?.type === "command" &&
          ALLOWED_COMMANDS.has(msg.action) &&
          (!sessionToken || msg.sessionToken === sessionToken)
        ) {
          onCommand?.(msg.action);
        }
      } catch {}
    };

    ws.onclose = () => {
      sessionToken = null;
      onStatusChange?.(false);
      if (closed) return;
      if (!everConnected) {
        // Companion is not running locally; stop quietly instead of spamming retries.
        companionUnavailable = true;
        return;
      }
      if (retryCount < MAX_RETRIES_AFTER_DISCONNECT) {
        retryCount += 1;
        retryTimer = setTimeout(connect, retryDelay);
        retryDelay = Math.min(15000, retryDelay * 2);
      }
    };

    ws.onerror = () => {
      try { ws?.close(); } catch {}
    };
  };

  connect();

  return {
    sendState(state) {
      lastState = state;
      if (ws && ws.readyState === WebSocket.OPEN) {
        const payload = JSON.stringify({ type: "state", sessionToken, ...state });
        if (payload !== lastSentJson) {
          lastSentJson = payload;
          ws.send(payload);
        }
      }
    },
    close() {
      closed = true;
      if (retryTimer) clearTimeout(retryTimer);
      try {
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: "state", sessionToken, active: false }));
        }
        ws?.close();
      } catch {}
    },
  };
}
