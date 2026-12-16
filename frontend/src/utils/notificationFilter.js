/**
 * Capture-Level Notification Filtering Pipeline
 *
 * Processes video frames from getDisplayMedia() on an offscreen canvas before
 * MediaRecorder encodes them. Audio tracks are passed through untouched.
 *
 * Detection heuristic:
 * - Monitors common desktop toast notification corners (bottom-right, top-right)
 *   on a downscaled analysis buffer every 4 frames to keep CPU usage minimal.
 * - Detects sudden high-contrast rectangular card overlays (e.g. Windows/macOS
 *   toast banners) and masks the detected corner region with a privacy blur/tint.
 */

export function createNotificationFilteredStream(rawStream, fps = 30) {
  const videoTrack = rawStream.getVideoTracks()[0];
  if (!videoTrack || typeof HTMLCanvasElement.prototype.captureStream !== "function") {
    return { stream: rawStream, supported: false, cleanup: () => {} };
  }

  const settings = videoTrack.getSettings?.() || {};
  const width = settings.width || 1280;
  const height = settings.height || 720;

  const video = document.createElement("video");
  video.srcObject = new MediaStream([videoTrack]);
  video.muted = true;
  video.playsInline = true;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { alpha: false });

  // Small analysis canvas for lightweight corner inspection
  const probeCanvas = document.createElement("canvas");
  const probeW = 160;
  const probeH = 90;
  probeCanvas.width = probeW;
  probeCanvas.height = probeH;
  const probeCtx = probeCanvas.getContext("2d", { willReadFrequently: true });

  let rafId = 0;
  let stopped = false;
  let frameCount = 0;
  let activeMasks = []; // { x, y, w, h } in full-res coordinates
  let prevCornerLuma = { br: null, tr: null };

  const sampleCornerLuma = (rx, ry, rw, rh) => {
    const data = probeCtx.getImageData(rx, ry, rw, rh).data;
    let sum = 0;
    let edges = 0;
    for (let i = 0; i < data.length; i += 4) {
      const luma = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      sum += luma;
      if (i > 4) {
        const prev = 0.299 * data[i - 4] + 0.587 * data[i - 3] + 0.114 * data[i - 2];
        if (Math.abs(luma - prev) > 28) edges++;
      }
    }
    const pixels = data.length / 4;
    return { avg: sum / pixels, edgeRatio: edges / pixels };
  };

  const detectNotifications = () => {
    probeCtx.drawImage(video, 0, 0, probeW, probeH);
    const masks = [];

    // Bottom-right corner (Windows 10/11, Linux)
    const br = sampleCornerLuma(probeW - 44, probeH - 24, 42, 22);
    if (prevCornerLuma.br !== null) {
      const delta = Math.abs(br.avg - prevCornerLuma.br);
      if (delta > 18 && br.edgeRatio > 0.04) {
        masks.push({ x: width - Math.round(width * 0.26), y: height - Math.round(height * 0.18), w: Math.round(width * 0.25), h: Math.round(height * 0.16) });
      }
    }
    prevCornerLuma.br = prevCornerLuma.br === null ? br.avg : prevCornerLuma.br * 0.85 + br.avg * 0.15;

    // Top-right corner (macOS)
    const tr = sampleCornerLuma(probeW - 44, 2, 42, 22);
    if (prevCornerLuma.tr !== null) {
      const delta = Math.abs(tr.avg - prevCornerLuma.tr);
      if (delta > 18 && tr.edgeRatio > 0.04) {
        masks.push({ x: width - Math.round(width * 0.26), y: Math.round(height * 0.02), w: Math.round(width * 0.25), h: Math.round(height * 0.14) });
      }
    }
    prevCornerLuma.tr = prevCornerLuma.tr === null ? tr.avg : prevCornerLuma.tr * 0.85 + tr.avg * 0.15;

    activeMasks = masks;
  };

  const renderFrame = () => {
    if (stopped) return;
    if (video.readyState >= 2) {
      ctx.drawImage(video, 0, 0, width, height);
      if (frameCount % 4 === 0) {
        detectNotifications();
      }
      for (const m of activeMasks) {
        ctx.save();
        ctx.fillStyle = "rgba(15, 23, 42, 0.92)";
        ctx.beginPath();
        ctx.roundRect(m.x, m.y, m.w, m.h, 12);
        ctx.fill();
        ctx.restore();
      }
      frameCount++;
    }
    rafId = requestAnimationFrame(renderFrame);
  };

  video.play().then(() => {
    if (!stopped) renderFrame();
  }).catch(() => {});

  const processedVideoStream = canvas.captureStream(fps);
  const outputStream = new MediaStream([
    ...processedVideoStream.getVideoTracks(),
    ...rawStream.getAudioTracks(),
  ]);

  const cleanup = () => {
    stopped = true;
    if (rafId) cancelAnimationFrame(rafId);
    video.pause();
    video.srcObject = null;
    processedVideoStream.getTracks().forEach((t) => t.stop());
  };

  return { stream: outputStream, supported: true, cleanup };
}
