/**
 * Browser-native Always-On-Top Floating Toolbar via Document Picture-in-Picture API
 * (Supported in Chrome / Edge 116+). Floats above all browser tabs and desktop apps.
 */

export function isDocumentPipSupported() {
  return typeof window !== "undefined" && "documentPictureInPicture" in window;
}

export async function openPipToolbar({
  phase,
  elapsedText,
  cameraEnabled,
  cameraVisible,
  onTogglePause,
  onSaveTillNow,
  onScreenshot,
  onToggleCameraVisible,
  onEndRecording,
}) {
  if (!isDocumentPipSupported()) return null;

  const pipWin = await window.documentPictureInPicture.requestWindow({
    width: 390,
    height: 68,
  });

  const doc = pipWin.document;
  doc.title = "VertexRecord Controls";
  doc.body.style.cssText =
    "margin:0;background:#090d16;color:#fff;font-family:system-ui,-apple-system,sans-serif;display:flex;align-items:center;justify-content:space-between;padding:10px 14px;height:100vh;box-sizing:border-box;user-select:none;";

  doc.body.innerHTML = `
    <div style="display:flex;align-items:center;gap:8px;">
      <span id="vr-dot" style="width:10px;height:10px;border-radius:999px;background:#f43f5e;box-shadow:0 0 8px rgba(244,63,94,.8);"></span>
      <span id="vr-timer" style="font-family:monospace;font-size:13px;font-weight:700;">${elapsedText}</span>
    </div>
    <div style="display:flex;align-items:center;gap:6px;">
      <button id="vr-pause" title="Pause / Resume" style="border:0;border-radius:999px;padding:6px 10px;background:rgba(255,255,255,.12);color:#fff;font-size:11px;font-weight:600;cursor:pointer;">${phase === "paused" ? "Resume" : "Pause"}</button>
      <button id="vr-save" title="Save Till This Point" style="border:0;border-radius:999px;padding:6px 10px;background:rgba(99,102,241,.35);color:#e0e7ff;font-size:11px;font-weight:600;cursor:pointer;">Save Now</button>
      <button id="vr-shot" title="Screenshot" style="border:0;border-radius:999px;padding:6px 10px;background:rgba(255,255,255,.12);color:#fff;font-size:11px;font-weight:600;cursor:pointer;">Snap</button>
      ${cameraEnabled ? `<button id="vr-cam" title="Toggle Camera" style="border:0;border-radius:999px;padding:6px 10px;background:rgba(255,255,255,.12);color:#fff;font-size:11px;font-weight:600;cursor:pointer;">${cameraVisible ? "Cam On" : "Cam Off"}</button>` : ""}
      <button id="vr-stop" title="End Recording" style="border:0;border-radius:999px;padding:6px 10px;background:#f43f5e;color:#fff;font-size:11px;font-weight:700;cursor:pointer;">End</button>
    </div>
  `;

  doc.getElementById("vr-pause")?.addEventListener("click", () => onTogglePause?.());
  doc.getElementById("vr-save")?.addEventListener("click", () => onSaveTillNow?.());
  doc.getElementById("vr-shot")?.addEventListener("click", () => onScreenshot?.());
  doc.getElementById("vr-cam")?.addEventListener("click", () => onToggleCameraVisible?.());
  doc.getElementById("vr-stop")?.addEventListener("click", () => onEndRecording?.());

  return {
    update({ phase: nextPhase, elapsedText: nextTime, cameraVisible: nextCamVis }) {
      if (pipWin.closed) return;
      const dot = doc.getElementById("vr-dot");
      const timer = doc.getElementById("vr-timer");
      const pauseBtn = doc.getElementById("vr-pause");
      const camBtn = doc.getElementById("vr-cam");
      if (dot) dot.style.background = nextPhase === "paused" ? "#fbbf24" : "#f43f5e";
      if (timer) timer.textContent = nextTime;
      if (pauseBtn) pauseBtn.textContent = nextPhase === "paused" ? "Resume" : "Pause";
      if (camBtn) camBtn.textContent = nextCamVis ? "Cam On" : "Cam Off";
    },
    close() {
      if (!pipWin.closed) pipWin.close();
    },
  };
}
