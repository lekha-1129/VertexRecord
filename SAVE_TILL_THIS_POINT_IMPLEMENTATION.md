# Save Till This Point & Screenshot — Implementation

- **Chunked Recording:** `MediaRecorder.start(1000)` collects 1-second chunks into `chunksRef.current`.
- **Save Till This Point:** `saveTillThisPoint()` in `Recorder.jsx` snapshots `[...chunksRef.current]`, builds a `Blob`, and uploads/saves it via `saveRecordingToCloud()` without stopping `MediaRecorder` or resetting the timer.
- **Screenshot:** `takeScreenshot()` calls `pipelineRef.current.captureScreenshot()` (or captures from the active screen track) to export the exact composed frame (including webcam overlay if enabled) as a timestamped `.png`.
