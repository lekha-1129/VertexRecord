/**
 * Secure WebSocket bridge to the optional VertexRecord Electron Desktop Companion
 * running on 127.0.0.1:47821. Automatically reconnects if started after page load.
 */

export function connectCompanionBridge({ onCommand, onStatusChange }) {
  let ws = null;
  let closed = false;
  let retryTimer = null;
  let lastState = null;

  const connect = () => {
    if (closed) return;
    try {
      ws = new WebSocket("ws://127.0.0.1:47821");
    } catch {
      onStatusChange?.(false);
      retryTimer = setTimeout(connect, 3000);
      return;
    }

    ws.onopen = () => {
      if (closed) return;
      onStatusChange?.(true);
      if (lastState) {
        ws.send(JSON.stringify({ type: "state", ...lastState }));
      }
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg?.type === "command" && msg.action) {
          onCommand?.(msg.action);
        }
      } catch {}
    };

    ws.onclose = () => {
      onStatusChange?.(false);
      if (!closed) retryTimer = setTimeout(connect, 3000);
    };

    ws.onerror = () => {
      onStatusChange?.(false);
    };
  };

  connect();

  return {
    sendState(state) {
      lastState = state;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "state", ...state }));
      }
    },
    close() {
      closed = true;
      if (retryTimer) clearTimeout(retryTimer);
      try {
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: "state", active: false }));
        }
        ws?.close();
      } catch {}
    },
  };
}
