/**
 * Unified Screen + Notification-Filter + Webcam Canvas Composition Pipeline
 *
 * Uses a Web Worker interval ticker so canvas frame composition continues smoothly
 * even when the VertexRecord browser tab is in the background or minimized
 * (unlike requestAnimationFrame, which browsers throttle to 0-1 FPS in background tabs).
 *
 * Layer order:
 * 1. Screen capture (getDisplayMedia)
 * 2. Optional notification filtering (screen layer only — never masks webcam)
 * 3. Webcam overlay drawn on top with canvas clipping paths
 * 4. Audio tracks passed through untouched
 */

function createWorkerTicker(intervalMs, onTick) {
  const code = `
    let id = null;
    self.onmessage = (e) => {
      if (e.data.cmd === 'start') {
        if (id) clearInterval(id);
        id = setInterval(() => self.postMessage(1), e.data.ms);
      } else if (e.data.cmd === 'stop') {
        if (id) clearInterval(id);
        id = null;
      }
    };
  `;
  const blob = new Blob([code], { type: "application/javascript" });
  const url = URL.createObjectURL(blob);
  const worker = new Worker(url);
  worker.onmessage = onTick;
  worker.postMessage({ cmd: "start", ms: intervalMs });

  return () => {
    worker.postMessage({ cmd: "stop" });
    worker.terminate();
    URL.revokeObjectURL(url);
  };
}

export function createComposedStream({
  screenStream,
  webcamStream = null,
  fps = 30,
  filterNotifications = false,
  initialCameraConfig = {
    visible: true,
    shape: "circle",
    xRatio: 0.8,
    yRatio: 0.74,
    sizeRatio: 0.16,
    borderWidth: 3,
    borderColor: "#6366f1",
    shadow: true,
  },
}) {
  const screenTrack = screenStream.getVideoTracks()[0];
  if (!screenTrack || typeof HTMLCanvasElement.prototype.captureStream !== "function") {
    return {
      stream: screenStream,
      supported: false,
      updateCameraConfig: () => {},
      setWebcamStream: () => {},
      captureScreenshot: () => null,
      cleanup: () => {},
    };
  }

  const settings = screenTrack.getSettings?.() || {};
  const width = settings.width || 1280;
  const height = settings.height || 720;

  const screenVideo = document.createElement("video");
  screenVideo.srcObject = new MediaStream([screenTrack]);
  screenVideo.muted = true;
  screenVideo.playsInline = true;

  const camVideo = document.createElement("video");
  camVideo.muted = true;
  camVideo.playsInline = true;
  if (webcamStream) {
    camVideo.srcObject = webcamStream;
    camVideo.play().catch(() => {});
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { alpha: false, desynchronized: true });
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  const probeCanvas = document.createElement("canvas");
  const probeW = 160;
  const probeH = 90;
  probeCanvas.width = probeW;
  probeCanvas.height = probeH;
  const probeCtx = probeCanvas.getContext("2d", { willReadFrequently: true });

  let camConfig = { ...initialCameraConfig };
  let stopped = false;
  let frameCount = 0;
  let activeMasks = [];
  const cornerState = {
    br: { baseline: null, maskedUntil: 0 },
    tr: { baseline: null, maskedUntil: 0 },
  };
  let stopTicker = null;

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

  const evaluateCorner = (key, sample, box) => {
    const st = cornerState[key];
    const now = Date.now();
    if (st.baseline === null) {
      st.baseline = sample.avg;
      return null;
    }
    const delta = Math.abs(sample.avg - st.baseline);
    const isCurrentlyMasked = st.maskedUntil > now;

    if (!isCurrentlyMasked && delta > 18 && sample.edgeRatio > 0.04) {
      // Freeze baseline while notification is visible so mask doesn't fade early
      st.maskedUntil = now + 6000;
      return box;
    }
    if (isCurrentlyMasked) {
      // Keep masking until corner returns close to frozen baseline or 6s timeout
      if (delta < 8) {
        st.maskedUntil = 0;
        st.baseline = sample.avg;
        return null;
      }
      return box;
    }
    // Slowly adapt baseline only when unmasked
    st.baseline = st.baseline * 0.9 + sample.avg * 0.1;
    return null;
  };

  const detectNotifications = () => {
    probeCtx.drawImage(screenVideo, 0, 0, probeW, probeH);
    const masks = [];
    const brMask = evaluateCorner(
      "br",
      sampleCornerLuma(probeW - 44, probeH - 24, 42, 22),
      { x: width - Math.round(width * 0.26), y: height - Math.round(height * 0.18), w: Math.round(width * 0.25), h: Math.round(height * 0.16) }
    );
    if (brMask) masks.push(brMask);

    const trMask = evaluateCorner(
      "tr",
      sampleCornerLuma(probeW - 44, 2, 42, 22),
      { x: width - Math.round(width * 0.26), y: Math.round(height * 0.02), w: Math.round(width * 0.25), h: Math.round(height * 0.14) }
    );
    if (trMask) masks.push(trMask);
    activeMasks = masks;
  };

  const drawWebcamOverlay = () => {
    if (!camConfig.visible || !camVideo.srcObject || camVideo.readyState < 2) return;

    const baseSize = Math.round(width * Math.min(0.4, Math.max(0.08, camConfig.sizeRatio)));
    const camW = camConfig.shape === "rectangle" ? Math.round(baseSize * 1.45) : baseSize;
    const camH = baseSize;
    const x = Math.max(0, Math.min(width - camW, Math.round(camConfig.xRatio * width)));
    const y = Math.max(0, Math.min(height - camH, Math.round(camConfig.yRatio * height)));

    ctx.save();
    ctx.beginPath();
    if (camConfig.shape === "circle") {
      ctx.arc(x + camW / 2, y + camH / 2, Math.min(camW, camH) / 2, 0, Math.PI * 2);
    } else if (camConfig.shape === "rounded") {
      ctx.roundRect(x, y, camW, camH, 18);
    } else {
      ctx.rect(x, y, camW, camH);
    }
    ctx.closePath();

    // Low-cost outer drop-halo stroke (avoids expensive per-frame shadowBlur)
    if (camConfig.shadow) {
      ctx.lineWidth = (camConfig.borderWidth || 0) + 4;
      ctx.strokeStyle = "rgba(0, 0, 0, 0.35)";
      ctx.stroke();
    }

    ctx.save();
    ctx.clip();
    const vw = camVideo.videoWidth || camW;
    const vh = camVideo.videoHeight || camH;
    const scale = Math.max(camW / vw, camH / vh);
    const dw = vw * scale;
    const dh = vh * scale;
    ctx.drawImage(camVideo, x + (camW - dw) / 2, y + (camH - dh) / 2, dw, dh);
    ctx.restore();

    if (camConfig.borderWidth > 0) {
      ctx.lineWidth = camConfig.borderWidth;
      ctx.strokeStyle = camConfig.borderColor || "#6366f1";
      ctx.stroke();
    }
    ctx.restore();
  };

  const renderFrame = () => {
    if (stopped || screenVideo.readyState < 2) return;
    ctx.drawImage(screenVideo, 0, 0, width, height);

    if (filterNotifications) {
      if (frameCount % 10 === 0) detectNotifications();
      for (const m of activeMasks) {
        ctx.save();
        ctx.fillStyle = "rgba(15, 23, 42, 0.92)";
        ctx.beginPath();
        ctx.roundRect(m.x, m.y, m.w, m.h, 12);
        ctx.fill();
        ctx.restore();
      }
    }

    drawWebcamOverlay();
    frameCount++;
  };

  const intervalMs = Math.max(16, Math.round(1000 / Math.min(60, Math.max(15, fps))));
  screenVideo.play().then(() => {
    if (!stopped) {
      renderFrame();
      stopTicker = createWorkerTicker(intervalMs, renderFrame);
    }
  }).catch(() => {});

  const composedVideoStream = canvas.captureStream(fps);
  const composedTrack = composedVideoStream.getVideoTracks()[0];
  if (composedTrack && "contentHint" in composedTrack) {
    composedTrack.contentHint = "detail";
  }
  const outputStream = new MediaStream([
    ...composedVideoStream.getVideoTracks(),
    ...screenStream.getAudioTracks(),
  ]);

  return {
    stream: outputStream,
    supported: true,
    updateCameraConfig: (next) => {
      camConfig = { ...camConfig, ...next };
    },
    setWebcamStream: (nextStream) => {
      camVideo.srcObject = nextStream || null;
      if (nextStream) camVideo.play().catch(() => {});
    },
    captureScreenshot: () => {
      try {
        return canvas.toDataURL("image/png");
      } catch {
        return null;
      }
    },
    cleanup: () => {
      stopped = true;
      stopTicker?.();
      stopTicker = null;
      screenVideo.pause();
      screenVideo.srcObject = null;
      camVideo.pause();
      camVideo.srcObject = null;
      composedVideoStream.getTracks().forEach((t) => t.stop());
    },
  };
}
