# Capture-Level Notification Filtering — Implementation

## Overview
Replaced the previous Do Not Disturb / Focus mode reminder approach with **Capture-Level Notification Filtering** (`frontend/src/utils/notificationFilter.js`).

## Architecture
`getDisplayMedia()` → Hidden `<video>` + `<canvas>` frame processor (`createNotificationFilteredStream`) → Corner overlay detection → Privacy mask on `<canvas>` → `canvas.captureStream(fps)` + original audio tracks → `MediaRecorder`

## Detection & Masking Technique
- **Lightweight downscaled analysis:** Every 4th frame is drawn to a `160×90` probe canvas.
- **Corner monitoring:** Samples the bottom-right (Windows/Linux) and top-right (macOS) notification corners for sudden luminance/edge-ratio spikes characteristic of toast overlays.
- **Masking:** When detected, draws a rounded dark privacy mask (`rgba(15, 23, 42, 0.92)`) over that corner region in the recorded output canvas without altering the user's actual desktop display.
- **Audio preservation:** `rawStream.getAudioTracks()` are passed directly into the output `MediaStream` untouched.

## Limitations
- Browser screen capture does not expose an OS notification API; detection is heuristic-based and targets standard corner toast positions.
- Non-standard notification positions or custom floating popups may not be masked.
