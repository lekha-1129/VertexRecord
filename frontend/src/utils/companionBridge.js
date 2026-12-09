/**
 * Secure WebSocket bridge to the optional VertexRecord Electron Desktop Companion
 * running on 127.0.0.1:47821.
 * Features:
 * - Exponential backoff reconnection (1s -> 15s cap)
 * - Per-connection session token validation
 * - Duplicate state payload suppression
 */

const ALLOWED_COMMANDS = new Set(["toggle_pause", "save_till_now", "screenshot", "toggle_camera", "stop"]);

export function connectCompanionBridge({ onCommand, onStatusChange }) {
  let ws = null;
  let closed = false;
  let retryTimer = null;
  let retryDelay = 1000;
  let sessionToken = null;
  let lastState = null;
  let lastSentJson = "";

  const connect = () => {
    if (closed) return;
    try {
      ws = new WebSocket("ws://127.0.0.1:47821");
    } catch {
      onStatusChange?.(false);
      retryTimer = setTimeout(connect, retryDelay);
      retryDelay = Math.min(15000, retryDelay * 2);
      return;
    }

    ws.onopen = () => {
      if (closed) return;
      retryDelay = 1000;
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
      if (!closed) {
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
