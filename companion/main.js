const { app, BrowserWindow, ipcMain, screen } = require("electron");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { WebSocketServer } = require("ws");

const PORT = 47821;
const TRUSTED_ORIGIN_RE = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$|^https:\/\/[a-z0-9-]+\.vercel\.app$/i;
const ALLOWED_COMMANDS = new Set(["toggle_pause", "save_till_now", "screenshot", "toggle_camera", "stop"]);

let win = null;
let recordingSocket = null;
let recordingSessionToken = null;

function getPosFile() {
  return path.join(app.getPath("userData"), "toolbar-pos.json");
}

function loadSavedPos() {
  try {
    const data = JSON.parse(fs.readFileSync(getPosFile(), "utf8"));
    if (typeof data.x === "number" && typeof data.y === "number") return data;
  } catch {}
  const { workArea } = screen.getPrimaryDisplay();
  return { x: Math.round(workArea.x + workArea.width / 2 - 85), y: workArea.y + 16 };
}

function clampToDisplay(x, y, width, height) {
  const display = screen.getDisplayMatching({ x, y, width, height });
  const area = display.workArea;
  return {
    x: Math.max(area.x + 8, Math.min(area.x + area.width - width - 8, x)),
    y: Math.max(area.y + 8, Math.min(area.y + area.height - height - 8, y)),
  };
}

function savePos(x, y) {
  try {
    fs.writeFileSync(getPosFile(), JSON.stringify({ x, y }));
  } catch {}
}

function createToolbarWindow() {
  const saved = loadSavedPos();
  const initial = clampToDisplay(saved.x, saved.y, 170, 48);

  win = new BrowserWindow({
    width: 170,
    height: 48,
    x: initial.x,
    y: initial.y,
    frame: false,
    transparent: false,
    backgroundColor: "#0f172a",
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    hasShadow: true,
    show: false,
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false,
    },
  });

  win.setAlwaysOnTop(true, "screen-saver");
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.loadFile(path.join(__dirname, "toolbar.html"));

  win.on("moved", () => {
    if (!win) return;
    const [x, y] = win.getPosition();
    savePos(x, y);
  });
}

function showToolbar() {
  if (!win) return;
  if (!win.isVisible()) {
    console.log("[VertexRecord Companion] Showing always-on-top toolbar");
    win.showInactive();
  }
  win.setAlwaysOnTop(true, "screen-saver");
  win.moveTop();
}

function startBridgeServer() {
  const wss = new WebSocketServer({
    host: "127.0.0.1",
    port: PORT,
    maxPayload: 8192,
    verifyClient: ({ origin }, cb) => {
      if (!origin || TRUSTED_ORIGIN_RE.test(origin)) return cb(true);
      return cb(false, 403, "Untrusted origin");
    },
  });

  console.log(`[VertexRecord Companion] WebSocket bridge listening on ws://127.0.0.1:${PORT}`);

  wss.on("connection", (ws) => {
    const clientToken = crypto.randomUUID();
    ws.send(JSON.stringify({ type: "hello", sessionToken: clientToken }));
    console.log("[VertexRecord Companion] Browser connected");

    ws.on("message", (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (!msg || typeof msg !== "object") return;
        if (msg.type === "state") {
          if (msg.sessionToken && msg.sessionToken !== clientToken) return;
          if (msg.active) {
            recordingSocket = ws;
            recordingSessionToken = clientToken;
            showToolbar();
            win?.webContents.send("recorder-state", {
              phase: msg.phase === "paused" ? "paused" : "recording",
              elapsedText: String(msg.elapsedText || "00:00").slice(0, 12),
              cameraEnabled: Boolean(msg.cameraEnabled),
              cameraVisible: Boolean(msg.cameraVisible),
            });
          } else if (recordingSocket === ws) {
            recordingSocket = null;
            recordingSessionToken = null;
            win?.hide();
          }
        }
      } catch {}
    });

    ws.on("close", () => {
      console.log("[VertexRecord Companion] Browser disconnected");
      if (recordingSocket === ws) {
        recordingSocket = null;
        recordingSessionToken = null;
        win?.hide();
      }
    });
  });
}

ipcMain.on("toolbar-command", (_e, action) => {
  if (!ALLOWED_COMMANDS.has(action)) return;
  if (recordingSocket && recordingSocket.readyState === 1) {
    recordingSocket.send(
      JSON.stringify({ type: "command", action, sessionToken: recordingSessionToken })
    );
  }
});

ipcMain.on("resize-toolbar", (_e, expanded) => {
  if (!win) return;
  const targetW = expanded ? 430 : 170;
  const targetH = 48;
  const [curX, curY] = win.getPosition();
  const clamped = clampToDisplay(curX, curY, targetW, targetH);
  win.setBounds({ x: clamped.x, y: clamped.y, width: targetW, height: targetH });
  win.setAlwaysOnTop(true, "screen-saver");
});

app.whenReady().then(() => {
  createToolbarWindow();
  startBridgeServer();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
