# Desktop Companion Implementation (`companion/`)

## Choice: Electron vs Tauri
Node.js `v25.7.0` is installed on the target Windows system while Rust/Cargo is not installed, making **Electron** (`companion/`) the most practical, lightweight, runnable companion choice.

## Files
- `companion/package.json` — `electron` + `ws`
- `companion/main.js` — Always-on-top transparent pill `BrowserWindow` + origin-restricted `127.0.0.1:47821` WebSocket bridge
- `companion/toolbar.html` — Collapsible/expandable glassmorphic pill with `-webkit-app-region: drag` handle and recording controls (`Pause/Resume`, `Save Now`, `Snap`, `Cam`, `End`)

## How to Run
```powershell
cd companion
npm install
npm start
```
Once running, start a recording in VertexRecord and the floating pill will automatically appear above all desktop applications.
