# Recording Session Architecture

- **Single `MediaRecorder` Session:** One `MediaRecorder` instance runs for the entire session (`rec.start(1000)`), regardless of tab switches, webcam moves/resizes, or `Save Till This Point` snapshots.
- **Save Till This Point (`saveTillThisPoint`):** Flushes buffered media via `rec.requestData()`, awaits `dataavailable` (with a 400ms safety timeout), snapshots `[...chunksRef.current]`, and uploads to Supabase Storage without interrupting recording.
- **Clean Resource Lifecycle:** `pipelineRef.current.cleanup()` now runs inside `cleanup()` after `rec.onstop` so final frames are always flushed before stopping tracks.
