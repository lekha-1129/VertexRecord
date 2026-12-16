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
    "margin:0;background:#121212;color:#f5f5f5;font-family:system-ui,-apple-system,sans-serif;display:flex;align-items:center;justify-content:space-between;padding:8px 14px;height:100vh;box-sizing:border-box;user-select:none;border-top:1px solid #2a2a2a;";

  doc.body.innerHTML = `
    <style>
      .vr-btn{border:1px solid #303030;border-radius:999px;padding:6px 11px;background:#222;color:#e5e5e5;font-size:11px;font-weight:600;cursor:pointer;transition:background .15s,border-color .15s,transform .1s;}
      .vr-btn:hover{background:#2d2d2d;border-color:#444;color:#fff;}
      .vr-btn:active{transform:scale(.96);}
      .vr-save{background:rgba(245,214,110,.15);border-color:rgba(245,214,110,.38);color:#F5D66E;}
      .vr-save:hover{background:rgba(245,214,110,.26);border-color:rgba(245,214,110,.6);color:#F5D66E;}
      .vr-stop{background:#f43f5e;border-color:#f43f5e;color:#fff;font-weight:700;}
      .vr-stop:hover{background:#fb7185;border-color:#fb7185;color:#fff;}
    </style>
    <div style="display:flex;align-items:center;gap:8px;">
      <span id="vr-dot" style="width:9px;height:9px;border-radius:999px;background:${phase === "paused" ? "#F5D66E" : "#f43f5e"};box-shadow:0 0 9px ${phase === "paused" ? "rgba(245,214,110,.7)" : "rgba(244,63,94,.85)"};"></span>
      <span id="vr-timer" style="font-family:ui-monospace,monospace;font-size:13px;font-weight:700;font-variant-numeric:tabular-nums;">${elapsedText}</span>
    </div>
    <div style="display:flex;align-items:center;gap:6px;border-left:1px solid #2b2b2b;padding-left:10px;">
      <button id="vr-pause" class="vr-btn" title="Pause / Resume">${phase === "paused" ? "Resume" : "Pause"}</button>
      <button id="vr-save" class="vr-btn vr-save" title="Save Till This Point">Save Now</button>
      <button id="vr-shot" class="vr-btn" title="Screenshot">Snap</button>
      ${cameraEnabled ? `<button id="vr-cam" class="vr-btn" title="Toggle Camera">${cameraVisible ? "Cam On" : "Cam Off"}</button>` : ""}
      <button id="vr-stop" class="vr-btn vr-stop" title="End Recording">End</button>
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
      if (dot) {
        dot.style.background = nextPhase === "paused" ? "#F5D66E" : "#f43f5e";
        dot.style.boxShadow =
          nextPhase === "paused" ? "0 0 8px rgba(245,214,110,.65)" : "0 0 9px rgba(244,63,94,.85)";
      }
      if (timer) timer.textContent = nextTime;
      if (pauseBtn) pauseBtn.textContent = nextPhase === "paused" ? "Resume" : "Pause";
      if (camBtn) camBtn.textContent = nextCamVis ? "Cam On" : "Cam Off";
    },
    close() {
      if (!pipWin.closed) pipWin.close();
    },
  };
}
