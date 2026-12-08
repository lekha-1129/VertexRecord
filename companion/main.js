const { app, BrowserWindow, ipcMain, screen } = require("electron");
const path = require("path");
const { WebSocketServer } = require("ws");

const PORT = 47821;
const TRUSTED_ORIGIN_RE = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$|^https:\/\/[a-z0-9-]+\.vercel\.app$/i;

let win = null;
let recordingSocket = null;

function createToolbarWindow() {
  const { width: screenW } = screen.getPrimaryDisplay().workAreaSize;

  win = new BrowserWindow({
    width: 170,
    height: 48,
    x: Math.round(screenW / 2 - 85),
    y: 16,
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
    verifyClient: ({ origin }, cb) => {
      if (!origin || TRUSTED_ORIGIN_RE.test(origin)) return cb(true);
      return cb(false, 403, "Untrusted origin");
    },
  });

  console.log(`[VertexRecord Companion] WebSocket bridge listening on ws://127.0.0.1:${PORT}`);

  wss.on("connection", (ws) => {
    console.log("[VertexRecord Companion] Browser connected");

    ws.on("message", (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (msg.type === "state") {
          if (msg.active) {
            recordingSocket = ws;
            showToolbar();
            win?.webContents.send("recorder-state", msg);
          } else if (recordingSocket === ws) {
            recordingSocket = null;
            win?.hide();
          }
        }
      } catch {}
    });

    ws.on("close", () => {
      console.log("[VertexRecord Companion] Browser disconnected");
      if (recordingSocket === ws) {
        recordingSocket = null;
        win?.hide();
      }
    });
  });
}

ipcMain.on("toolbar-command", (_e, action) => {
  if (recordingSocket && recordingSocket.readyState === 1) {
    recordingSocket.send(JSON.stringify({ type: "command", action }));
  }
});

ipcMain.on("resize-toolbar", (_e, expanded) => {
  if (!win) return;
  win.setSize(expanded ? 430 : 170, 48);
  win.setAlwaysOnTop(true, "screen-saver");
});

app.whenReady().then(() => {
  createToolbarWindow();
  startBridgeServer();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
