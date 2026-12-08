# Toolbar & Composition Performance Optimization

## Root Causes Fixed
1. **Background-tab `requestAnimationFrame` throttling:** Replaced `requestAnimationFrame` in `frontend/src/utils/compositionPipeline.js` with a lightweight **Web Worker interval ticker**, keeping screen + webcam composition running smoothly when the VertexRecord tab is in the background or minimized.
2. **Timer drift & excessive re-renders:** Replaced `elapsed += 1` with wall-clock `Date.now()` tracking (`startedAtRef`, `pausedMsRef`) in `Recorder.jsx` so the timer stays accurate in background tabs.
3. **Toolbar drag lag:** Replaced Framer Motion drag/React state updates on every `pointermove` with GPU-accelerated `translate3d` DOM transforms and `React.memo` in `FloatingToolbar.jsx`.
4. **Notification probe frequency:** Reduced corner pixel sampling to every 6th frame on a `160×90` probe canvas with `desynchronized: true` context.
