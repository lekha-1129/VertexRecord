# System-Wide Floating Toolbar Architecture

## Why a Webpage Toolbar Disappears
A standard DOM element (`position: fixed`) lives inside the browser tab. When the user switches tabs, minimizes the browser, or opens another desktop app, the OS hides that tab's rendering surface.

## Two-Tier Always-On-Top Solution
1. **Browser-Native Document Picture-in-Picture (`frontend/src/utils/pipToolbar.js`):**
   - Supported in Chrome/Edge 116+. Pops out a genuine OS-level always-on-top mini window directly from the web app without any installation.
2. **Electron Desktop Companion (`companion/`):**
   - Frameless, transparent, `alwaysOnTop: true` (`screen-saver` level) floating pill window that stays visible across all desktop apps and monitors.
   - Communicates securely with the active VertexRecord web session over `ws://127.0.0.1:47821` with origin validation (`localhost`, `127.0.0.1`, `*.vercel.app`).
