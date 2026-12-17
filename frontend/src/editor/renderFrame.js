import { buildFilterCssForSegment, computeSmoothZoomRect } from "./effectCatalog.js";
import { DEFAULT_TEXT_FONT, buildCanvasFontString } from "./fontCatalog.js";
import { drawTransitionComposite } from "./transitionCatalog.js";

/**
 * Shared frame compositor used by both the live editor preview canvas
 * and the offline/browser-native export pipeline so preview and export match.
 */

let scratchCanvas = null;
let scratchCtx = null;

function getScratch(w, h) {
  if (!scratchCanvas) {
    scratchCanvas = typeof OffscreenCanvas !== "undefined"
      ? new OffscreenCanvas(Math.max(1, w), Math.max(1, h))
      : document.createElement("canvas");
    scratchCtx = scratchCanvas.getContext("2d");
  }
  if (scratchCanvas.width !== w || scratchCanvas.height !== h) {
    scratchCanvas.width = Math.max(1, w);
    scratchCanvas.height = Math.max(1, h);
  }
  return { canvas: scratchCanvas, ctx: scratchCtx };
}

export function getCroppedSourceRect(srcWidth, srcHeight, crop) {
  if (!crop || !crop.enabled) {
    return { sx: 0, sy: 0, sw: srcWidth, sh: srcHeight };
  }
  const x = Math.max(0, Math.min(0.98, Number(crop.x) || 0));
  const y = Math.max(0, Math.min(0.98, Number(crop.y) || 0));
  const w = Math.max(0.02, Math.min(1 - x, Number(crop.width) || 1));
  const h = Math.max(0.02, Math.min(1 - y, Number(crop.height) || 1));
  return {
    sx: Math.round(x * srcWidth),
    sy: Math.round(y * srcHeight),
    sw: Math.max(2, Math.round(w * srcWidth)),
    sh: Math.max(2, Math.round(h * srcHeight)),
  };
}

function drawBlurRegion(ctx, outWidth, outHeight, region) {
  const xNorm = Math.max(0, Math.min(1, Number(region.x) || 0));
  const yNorm = Math.max(0, Math.min(1, Number(region.y) || 0));
  const wNorm = Math.max(0, Math.min(1 - xNorm, Number(region.width) || 0));
  const hNorm = Math.max(0, Math.min(1 - yNorm, Number(region.height) || 0));
  const rx = Math.round(xNorm * outWidth);
  const ry = Math.round(yNorm * outHeight);
  const rw = Math.max(4, Math.min(outWidth - rx, Math.round(wNorm * outWidth)));
  const rh = Math.max(4, Math.min(outHeight - ry, Math.round(hNorm * outHeight)));
  if (rw <= 0 || rh <= 0 || rx >= outWidth || ry >= outHeight) return;

  const intensity = Math.max(1, Math.min(40, Number(region.intensity) || 14));
  const scaleFactor = outHeight / 720;

  if (region.mode === "pixelate") {
    const blockPx = Math.max(4, Math.round(intensity * 1.4 * scaleFactor));
    const smallW = Math.max(1, Math.round(rw / blockPx));
    const smallH = Math.max(1, Math.round(rh / blockPx));
    const { canvas: sc, ctx: sctx } = getScratch(smallW, smallH);
    sctx.imageSmoothingEnabled = true;
    sctx.clearRect(0, 0, smallW, smallH);
    sctx.drawImage(ctx.canvas, rx, ry, rw, rh, 0, 0, smallW, smallH);

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(sc, 0, 0, smallW, smallH, rx, ry, rw, rh);
    ctx.restore();
    return;
  }

  // Smooth Gaussian-style blur with padding so edge pixels don't darken
  const blurPx = Math.max(2, Math.round(intensity * scaleFactor));
  const pad = blurPx * 2;
  const sx = Math.max(0, rx - pad);
  const sy = Math.max(0, ry - pad);
  const sw = Math.min(outWidth - sx, rw + pad * 2);
  const sh = Math.min(outHeight - sy, rh + pad * 2);

  const { canvas: sc, ctx: sctx } = getScratch(sw, sh);
  sctx.save();
  sctx.clearRect(0, 0, sw, sh);
  if ("filter" in sctx) {
    sctx.filter = `blur(${blurPx}px)`;
    sctx.drawImage(ctx.canvas, sx, sy, sw, sh, 0, 0, sw, sh);
    sctx.filter = "none";
  } else {
    // Fallback downscale/upscale blur when CanvasRenderingContext2D.filter is unavailable
    const factor = Math.max(4, Math.round(blurPx * 0.8));
    const dw = Math.max(2, Math.round(sw / factor));
    const dh = Math.max(2, Math.round(sh / factor));
    sctx.imageSmoothingEnabled = true;
    sctx.drawImage(ctx.canvas, sx, sy, sw, sh, 0, 0, dw, dh);
    sctx.drawImage(sc, 0, 0, dw, dh, 0, 0, sw, sh);
  }
  sctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.rect(rx, ry, rw, rh);
  ctx.clip();
  ctx.drawImage(sc, rx - sx, ry - sy, rw, rh, rx, ry, rw, rh);
  ctx.restore();
}

function hexToRgba(hex, alpha = 1) {
  const clean = String(hex || "#000000").replace("#", "");
  const full = clean.length === 3
    ? clean.split("").map((c) => c + c).join("")
    : clean.padEnd(6, "0").slice(0, 6);
  const num = parseInt(full, 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha))})`;
}

function drawTextOverlay(ctx, outWidth, outHeight, overlay) {
  const text = String(overlay.text || "").trim();
  if (!text) return;

  const scale = outHeight / 720;
  const fontSize = Math.max(12, Math.round((Number(overlay.fontSize) || 32) * scale));
  const rawLines = text.split(/\r?\n/);
  const lineHeight = Math.round(fontSize * 1.28);

  ctx.save();
  ctx.font = buildCanvasFontString({
    fontFamily: overlay.fontFamily || DEFAULT_TEXT_FONT.fontFamily,
    fontWeight: overlay.fontWeight || DEFAULT_TEXT_FONT.fontWeight,
    fontStyle: overlay.fontStyle || DEFAULT_TEXT_FONT.fontStyle,
    fontSize,
  });
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";

  const padX = Math.round(fontSize * 0.55);
  const padY = Math.round(fontSize * 0.35);
  const targetBoxW = overlay.boxWidth ? Math.max(80, Number(overlay.boxWidth) * outWidth) : null;
  const maxTextW = targetBoxW ? Math.max(40, targetBoxW - padX * 2) : null;

  const lines = [];
  for (const rawLine of rawLines) {
    if (!maxTextW || ctx.measureText(rawLine).width <= maxTextW) {
      lines.push(rawLine);
      continue;
    }
    const words = rawLine.split(/\s+/);
    let current = "";
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxTextW) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
  }

  const maxLineWidth = lines.reduce((m, line) => Math.max(m, ctx.measureText(line).width), 0);
  const boxW = targetBoxW ? Math.max(targetBoxW, maxLineWidth + padX * 2) : maxLineWidth + padX * 2;
  const boxH = lines.length * lineHeight + padY * 2;

  const cx = Math.max(boxW / 2, Math.min(outWidth - boxW / 2, (Number(overlay.x) ?? 0.5) * outWidth));
  const cy = Math.max(boxH / 2, Math.min(outHeight - boxH / 2, (Number(overlay.y) ?? 0.82) * outHeight));

  const bgOpacity = overlay.bgOpacity ?? 0.65;
  if (bgOpacity > 0 && overlay.bgColor !== "transparent") {
    const rx = cx - boxW / 2;
    const ry = cy - boxH / 2;
    const radius = Math.min(16 * scale, boxH / 2);
    ctx.fillStyle = hexToRgba(overlay.bgColor || "#0b1026", bgOpacity);
    ctx.beginPath();
    if (ctx.roundRect) {
      ctx.roundRect(rx, ry, boxW, boxH, radius);
    } else {
      ctx.rect(rx, ry, boxW, boxH);
    }
    ctx.fill();
  }

  ctx.fillStyle = overlay.color || "#ffffff";
  ctx.shadowColor = "rgba(0,0,0,0.45)";
  ctx.shadowBlur = Math.round(6 * scale);
  const startY = cy - ((lines.length - 1) * lineHeight) / 2;
  lines.forEach((line, idx) => {
    ctx.fillText(line, cx, startY + idx * lineHeight);
  });
  ctx.restore();
}

function drawCursorHighlight(ctx, outWidth, outHeight, srcWidth, srcHeight, cropRect, cursorEvents, sourceTime, config) {
  if (!config?.enabled || !cursorEvents?.length) return;
  // Find latest cursor position at or before sourceTime
  let latest = null;
  for (let i = 0; i < cursorEvents.length; i++) {
    if (cursorEvents[i].t <= sourceTime) latest = cursorEvents[i];
    else break;
  }
  if (!latest) return;

  const relX = (latest.x * srcWidth - cropRect.sx) / cropRect.sw;
  const relY = (latest.y * srcHeight - cropRect.sy) / cropRect.sh;
  if (relX < 0 || relX > 1 || relY < 0 || relY > 1) return;

  const px = relX * outWidth;
  const py = relY * outHeight;
  const scale = outHeight / 720;
  const radius = (config.radius || 24) * scale;

  ctx.save();
  ctx.fillStyle = hexToRgba(config.color || "#6366f1", 0.28);
  ctx.strokeStyle = hexToRgba(config.color || "#6366f1", 0.85);
  ctx.lineWidth = Math.max(2, 2.5 * scale);
  ctx.beginPath();
  ctx.arc(px, py, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  if (config.clickRings) {
    for (let i = cursorEvents.length - 1; i >= 0; i--) {
      const ev = cursorEvents[i];
      if (ev.type === "click" && sourceTime - ev.t >= 0 && sourceTime - ev.t <= 0.45) {
        const progress = (sourceTime - ev.t) / 0.45;
        ctx.strokeStyle = hexToRgba(config.color || "#6366f1", 1 - progress);
        ctx.beginPath();
        ctx.arc(px, py, radius * (1 + progress * 1.1), 0, Math.PI * 2);
        ctx.stroke();
        break;
      }
    }
  }
  ctx.restore();
}

function drawEffectOverlays(ctx, outWidth, outHeight, activeEffects) {
  for (let i = 0; i < activeEffects.length; i++) {
    const fx = activeEffects[i];
    const intensity = Math.max(0, Math.min(1, Number(fx.intensity) ?? 0.7));
    if (intensity <= 0.005) continue;

    if (fx.presetId === "cool") {
      ctx.save();
      ctx.fillStyle = `rgba(56, 189, 248, ${(0.08 * intensity).toFixed(3)})`;
      ctx.fillRect(0, 0, outWidth, outHeight);
      ctx.restore();
    } else if (fx.presetId === "cinematic") {
      ctx.save();
      ctx.globalCompositeOperation = "soft-light";
      const grad = ctx.createLinearGradient(0, 0, outWidth, outHeight);
      grad.addColorStop(0, `rgba(245, 158, 11, ${(0.22 * intensity).toFixed(3)})`);
      grad.addColorStop(1, `rgba(13, 148, 136, ${(0.26 * intensity).toFixed(3)})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, outWidth, outHeight);
      ctx.restore();
    } else if (fx.presetId === "bloom") {
      const softness = Math.max(0.1, Math.min(1, Number(fx.softness) ?? 0.5));
      const blurPx = Math.max(4, Math.round(18 * softness * (outHeight / 720)));
      const { canvas: sc, ctx: sctx } = getScratch(outWidth, outHeight);
      sctx.save();
      sctx.clearRect(0, 0, outWidth, outHeight);
      if ("filter" in sctx) {
        sctx.filter = `blur(${blurPx}px) brightness(1.15)`;
      }
      sctx.drawImage(ctx.canvas, 0, 0, outWidth, outHeight);
      if ("filter" in sctx) sctx.filter = "none";
      sctx.restore();

      ctx.save();
      ctx.globalCompositeOperation = "screen";
      ctx.globalAlpha = 0.42 * intensity;
      ctx.drawImage(sc, 0, 0, outWidth, outHeight);
      ctx.restore();
    } else if (fx.presetId === "vignette") {
      const softness = Math.max(0.1, Math.min(1, Number(fx.softness) ?? 0.55));
      const innerR = Math.min(outWidth, outHeight) * (0.22 + 0.28 * softness);
      const outerR = Math.hypot(outWidth, outHeight) * 0.55;
      ctx.save();
      const grad = ctx.createRadialGradient(
        outWidth / 2,
        outHeight / 2,
        innerR,
        outWidth / 2,
        outHeight / 2,
        outerR
      );
      grad.addColorStop(0, "rgba(0,0,0,0)");
      grad.addColorStop(1, `rgba(0,0,0,${(0.78 * intensity).toFixed(3)})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, outWidth, outHeight);
      ctx.restore();
    }
  }
}

export function renderCompositeFrame({
  ctx,
  source,
  srcWidth,
  srcHeight,
  outWidth,
  outHeight,
  edl,
  editedTime,
  sourceTime = editedTime,
  cursorEvents = null,
  skipCrop = false,
  transitionBlend = null,
}) {
  if (!ctx || !outWidth || !outHeight) return;
  if (!transitionBlend && (!source || !srcWidth || !srcHeight)) return;

  const cropRect = skipCrop
    ? { sx: 0, sy: 0, sw: srcWidth || outWidth, sh: srcHeight || outHeight }
    : getCroppedSourceRect(srcWidth || outWidth, srcHeight || outHeight, edl?.crop);

  const activeEffects = (edl?.effectSegments || []).filter(
    (fx) => editedTime >= fx.startTime - 0.001 && editedTime <= fx.endTime + 0.001
  );

  let drawRect = cropRect;
  const filterParts = [];
  for (let i = 0; i < activeEffects.length; i++) {
    const fx = activeEffects[i];
    if (fx.kind === "filter") {
      const css = buildFilterCssForSegment(fx);
      if (css) filterParts.push(css);
    } else if (fx.presetId === "zoom" && !skipCrop) {
      drawRect = computeSmoothZoomRect(drawRect, fx, editedTime);
    }
  }

  ctx.save();
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, outWidth, outHeight);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  if ("filter" in ctx && filterParts.length > 0) {
    ctx.filter = filterParts.join(" ");
  }
  if (transitionBlend) {
    drawTransitionComposite({
      ctx,
      ...transitionBlend,
      outWidth,
      outHeight,
    });
  } else {
    ctx.drawImage(
      source,
      drawRect.sx,
      drawRect.sy,
      drawRect.sw,
      drawRect.sh,
      0,
      0,
      outWidth,
      outHeight
    );
  }
  if ("filter" in ctx) ctx.filter = "none";
  ctx.restore();

  if (activeEffects.length > 0) {
    drawEffectOverlays(ctx, outWidth, outHeight, activeEffects);
  }

  // 1. Privacy blur / pixelation regions (baked before text overlays so text remains readable)
  const blurs = edl?.blurRegions || [];
  for (let i = 0; i < blurs.length; i++) {
    const b = blurs[i];
    if (editedTime >= b.startTime - 0.001 && editedTime <= b.endTime + 0.001) {
      drawBlurRegion(ctx, outWidth, outHeight, b);
    }
  }

  // 2. Cursor highlighting (only when real cursor metadata exists)
  if (cursorEvents?.length) {
    drawCursorHighlight(ctx, outWidth, outHeight, srcWidth, srcHeight, cropRect, cursorEvents, sourceTime, edl?.cursorHighlight);
  }

  // 3. Text overlays
  const texts = edl?.textOverlays || [];
  for (let i = 0; i < texts.length; i++) {
    const t = texts[i];
    if (editedTime >= t.startTime - 0.001 && editedTime <= t.endTime + 0.001) {
      drawTextOverlay(ctx, outWidth, outHeight, t);
    }
  }
}
