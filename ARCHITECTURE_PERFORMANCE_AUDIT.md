# VertexRecord — Architecture Audit & Performance Optimization Plan

## 1. Inspected Components
- `companion/main.js`, `companion/toolbar.html`
- `frontend/src/utils/companionBridge.js`
- `frontend/src/utils/compositionPipeline.js`
- `frontend/src/utils/pipToolbar.js`
- `frontend/src/components/FloatingToolbar.jsx`
- `frontend/src/components/Recorder.jsx`

## 2. Findings & Bottlenecks Identified
1. **Electron Companion Multi-Monitor & Edge Overflow (`companion/main.js`):**
   - Window position is hardcoded to primary display center on launch and never persisted or clamped to the active monitor's `workArea` when expanding (`170px -> 430px`).
2. **WebSocket Security & Reconnection (`companion/main.js`, `companionBridge.js`):**
   - Commands from WebSocket clients are forwarded without an action allowlist or session token handshake.
   - `companionBridge.js` retries every 3s indefinitely without backoff and resends redundant state payloads.
3. **Canvas Rendering Cost (`compositionPipeline.js`):**
   - `ctx.shadowBlur = 14` runs on every recorded frame when webcam shadow is enabled, adding GPU/compositor cost at 30–60 FPS.
   - `getImageData` notification probing runs every 6 frames (~5x/sec at 30 FPS); sampling every 10 frames (~3x/sec) cuts GPU->CPU readbacks by ~40% with negligible latency impact.
4. **OffscreenCanvas & WebCodecs Evaluation:**
   - **OffscreenCanvas:** Requires `MediaStreamTrackProcessor` (Chromium-only) or per-frame `createImageBitmap` copies to feed `<video>` frames into a Worker. Keeping main-thread `<canvas>` driven by our **Web Worker ticker** avoids frame copies and preserves full browser compatibility.
   - **WebCodecs:** Adds manual muxing/audio-sync complexity without solving any current bottleneck. Retain `MediaRecorder`.

## 3. Targeted Implementation Plan
1. **Electron Companion (`companion/main.js`):** Persist window position per-session, clamp to active `screen.getDisplayMatching()` `workArea` on expand/move, and enforce command allowlisting + per-session token verification.
2. **WebSocket Bridge (`companionBridge.js`):** Add exponential backoff (`1s` to `15s`), duplicate state suppression, and session token handshake.
3. **Composition Pipeline (`compositionPipeline.js`):** Replace per-frame `shadowBlur` with a low-cost outer ring stroke and reduce `getImageData` probe cadence from every 6 frames to every 10 frames.
4. **Measure & Verify:** Run `npm run build`, `node --test tests/edl.test.mjs`, and inspect running Electron/Vite process RAM & CPU usage.
