# Dynamic Webcam Overlay — Implementation

- **UI Component:** `frontend/src/components/WebcamSettings.jsx`
- **Composition Pipeline:** `frontend/src/utils/compositionPipeline.js` (`createComposedStream`)
- **Layer Order:** Screen Capture -> Notification Filtering (screen layer only) -> Webcam Overlay (canvas clipping paths for `circle`, `rounded`, `square`, `rectangle` + border & shadow) -> `canvas.captureStream(fps)` + original audio tracks -> `MediaRecorder`.
- **Live Updates:** Moving, resizing, changing shape, or toggling visibility updates `camConfig` in `createComposedStream` immediately without restarting `MediaRecorder`.
