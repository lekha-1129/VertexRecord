export const DEFAULT_TRANSITION_DURATION = 0.5;
export const DEFAULT_TRANSITION_DIRECTION = "left";

export const TRANSITION_DURATIONS = [0.25, 0.5, 0.8, 1.0];

export const TRANSITION_DIRECTIONS = [
  { id: "left", label: "Left" },
  { id: "right", label: "Right" },
  { id: "up", label: "Up" },
  { id: "down", label: "Down" },
];

export const TRANSITION_PRESETS = [
  {
    id: "none",
    name: "None",
    shortLabel: "Cut",
    description: "Clean hard cut with no blend",
    supportsDirection: false,
  },
  {
    id: "dissolve",
    name: "Dissolve",
    shortLabel: "Dissolve",
    description: "Smooth cross-fade between clips",
    supportsDirection: false,
  },
  {
    id: "slide",
    name: "Slide",
    shortLabel: "Slide",
    description: "Incoming clip slides in over outgoing clip",
    supportsDirection: true,
  },
  {
    id: "circle-wipe",
    name: "Circle Wipe",
    shortLabel: "Circle",
    description: "Expanding circular iris reveal",
    supportsDirection: false,
  },
  {
    id: "colour-wipe",
    name: "Colour Wipe",
    shortLabel: "Colour",
    description: "Accent sweep bar leads the reveal",
    supportsDirection: true,
  },
  {
    id: "line-wipe",
    name: "Line Wipe",
    shortLabel: "Wipe",
    description: "Sharp directional edge wipe",
    supportsDirection: true,
  },
  {
    id: "match-move",
    name: "Match & Move",
    shortLabel: "Match",
    description: "Motion-bridge glide with subtle scale ease",
    supportsDirection: true,
  },
  {
    id: "flow",
    name: "Flow",
    shortLabel: "Flow",
    description: "Momentum push with subtle motion blur",
    supportsDirection: true,
  },
  {
    id: "stack",
    name: "Stack",
    shortLabel: "Stack",
    description: "Layered card slide over dimmed outgoing clip",
    supportsDirection: true,
  },
  {
    id: "chop",
    name: "Chop",
    shortLabel: "Chop",
    description: "Angled diagonal slice cut reveal",
    supportsDirection: true,
  },
  {
    id: "dip-to-black",
    name: "Dip to Black",
    shortLabel: "Dip Black",
    description: "Fade to black, then fade in next clip",
    supportsDirection: false,
  },
  {
    id: "zoom-push",
    name: "Zoom / Push",
    shortLabel: "Zoom",
    description: "Punch-in zoom and directional camera push",
    supportsDirection: true,
  },
];

const PRESET_MAP = new Map(TRANSITION_PRESETS.map((p) => [p.id, p]));

export function getTransitionPreset(id) {
  return PRESET_MAP.get(id) || PRESET_MAP.get("none");
}

export function normalizeTransitionDuration(val) {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_TRANSITION_DURATION;
  return Math.max(0.1, Math.min(2.0, Number(n.toFixed(2))));
}

export function normalizeTransitionDirection(dir) {
  return dir === "right" || dir === "up" || dir === "down" ? dir : "left";
}

/**
 * Resolve the effective transition across the cut seam between adjacent clip layouts.
 * Preference: nextSeg.entryTransition (if non-none), else prevSeg.exitTransition.
 */
export function resolveSeamTransition(prevSeg, nextSeg) {
  if (!prevSeg || !nextSeg) {
    return {
      type: "none",
      duration: DEFAULT_TRANSITION_DURATION,
      direction: DEFAULT_TRANSITION_DIRECTION,
    };
  }
  const entryType = nextSeg.entryTransition && nextSeg.entryTransition !== "none" ? nextSeg.entryTransition : null;
  const exitType = prevSeg.exitTransition && prevSeg.exitTransition !== "none" ? prevSeg.exitTransition : null;
  const rawType = entryType || exitType || "none";
  const preset = getTransitionPreset(rawType);
  const owner = entryType ? nextSeg : prevSeg;
  const maxAllowed = Math.max(0.1, Math.min(prevSeg.duration || 0.5, nextSeg.duration || 0.5));
  const duration = Math.min(maxAllowed, normalizeTransitionDuration(owner.transitionDuration));
  const direction = normalizeTransitionDirection(owner.transitionDirection);

  return {
    type: preset.id,
    duration: Number(duration.toFixed(3)),
    direction,
  };
}

/**
 * Find an active transition window at `editedTime` across `layouts`.
 * Blends symmetrically across `[seamTime - duration/2, seamTime + duration/2]`.
 */
export function findActiveTransitionAtTime(layouts, editedTime) {
  if (!Array.isArray(layouts) || layouts.length < 2) return null;
  const t = Number(editedTime) || 0;
  for (let i = 0; i < layouts.length - 1; i++) {
    const prevSeg = layouts[i];
    const nextSeg = layouts[i + 1];
    const seam = resolveSeamTransition(prevSeg, nextSeg);
    if (!seam.type || seam.type === "none") continue;
    const half = seam.duration / 2;
    const seamTime = prevSeg.editedEnd;
    const start = seamTime - half;
    const end = seamTime + half;
    if (t >= start - 0.0005 && t <= end + 0.0005) {
      const progress = Math.max(0, Math.min(1, (t - start) / Math.max(0.001, seam.duration)));
      return {
        seamIndex: i,
        prevSeg,
        nextSeg,
        seamTime,
        start,
        end,
        type: seam.type,
        direction: seam.direction,
        duration: seam.duration,
        progress,
      };
    }
  }
  return null;
}

function easeInOut(t) {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
}

function drawCoverImage(ctx, src, sw, sh, dx, dy, dw, dh) {
  if (!src || !sw || !sh) return;
  ctx.drawImage(src, 0, 0, sw, sh, dx, dy, dw, dh);
}

/**
 * Render a smooth Canvas 2D composite between `fromSource` (outgoing) and `toSource` (incoming)
 * for any of the 12 transition presets.
 */
export function drawTransitionComposite({
  ctx,
  fromSource,
  fromW,
  fromH,
  toSource,
  toW,
  toH,
  outWidth,
  outHeight,
  type = "none",
  direction = "left",
  progress = 0.5,
}) {
  if (!ctx || !outWidth || !outHeight) return;
  const p = easeInOut(progress);

  if (type === "none" || !fromSource || !toSource) {
    const src = p < 0.5 ? fromSource || toSource : toSource || fromSource;
    const sw = p < 0.5 ? fromW || toW : toW || fromW;
    const sh = p < 0.5 ? fromH || toH : toH || fromH;
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, outWidth, outHeight);
    drawCoverImage(ctx, src, sw, sh, 0, 0, outWidth, outHeight);
    return;
  }

  const vec =
    direction === "right"
      ? { x: 1, y: 0 }
      : direction === "up"
      ? { x: 0, y: -1 }
      : direction === "down"
      ? { x: 0, y: 1 }
      : { x: -1, y: 0 };

  ctx.save();
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, outWidth, outHeight);

  if (type === "dissolve") {
    ctx.globalAlpha = 1;
    drawCoverImage(ctx, fromSource, fromW, fromH, 0, 0, outWidth, outHeight);
    ctx.globalAlpha = p;
    drawCoverImage(ctx, toSource, toW, toH, 0, 0, outWidth, outHeight);
  } else if (type === "dip-to-black") {
    if (p < 0.5) {
      ctx.globalAlpha = Math.max(0, 1 - p * 2);
      drawCoverImage(ctx, fromSource, fromW, fromH, 0, 0, outWidth, outHeight);
    } else {
      ctx.globalAlpha = Math.max(0, (p - 0.5) * 2);
      drawCoverImage(ctx, toSource, toW, toH, 0, 0, outWidth, outHeight);
    }
  } else if (type === "slide" || type === "flow") {
    const offX = vec.x * outWidth;
    const offY = vec.y * outHeight;
    if (type === "flow") {
      // Slight scale & momentum fade
      const scaleOut = 1 - 0.06 * p;
      const wOut = outWidth * scaleOut;
      const hOut = outHeight * scaleOut;
      ctx.globalAlpha = 1 - 0.35 * p;
      drawCoverImage(
        ctx,
        fromSource,
        fromW,
        fromH,
        (outWidth - wOut) / 2 + offX * p * 0.45,
        (outHeight - hOut) / 2 + offY * p * 0.45,
        wOut,
        hOut
      );
      ctx.globalAlpha = 1;
      drawCoverImage(
        ctx,
        toSource,
        toW,
        toH,
        -offX * (1 - p),
        -offY * (1 - p),
        outWidth,
        outHeight
      );
    } else {
      drawCoverImage(ctx, fromSource, fromW, fromH, offX * p, offY * p, outWidth, outHeight);
      drawCoverImage(ctx, toSource, toW, toH, -offX * (1 - p), -offY * (1 - p), outWidth, outHeight);
    }
  } else if (type === "stack") {
    drawCoverImage(ctx, fromSource, fromW, fromH, 0, 0, outWidth, outHeight);
    ctx.fillStyle = `rgba(0,0,0,${(0.45 * p).toFixed(3)})`;
    ctx.fillRect(0, 0, outWidth, outHeight);
    const dx = -vec.x * outWidth * (1 - p);
    const dy = -vec.y * outHeight * (1 - p);
    drawCoverImage(ctx, toSource, toW, toH, dx, dy, outWidth, outHeight);
  } else if (type === "circle-wipe") {
    drawCoverImage(ctx, fromSource, fromW, fromH, 0, 0, outWidth, outHeight);
    const maxR = Math.hypot(outWidth / 2, outHeight / 2) + 4;
    ctx.beginPath();
    ctx.arc(outWidth / 2, outHeight / 2, maxR * p, 0, Math.PI * 2);
    ctx.clip();
    drawCoverImage(ctx, toSource, toW, toH, 0, 0, outWidth, outHeight);
  } else if (type === "line-wipe" || type === "colour-wipe") {
    drawCoverImage(ctx, fromSource, fromW, fromH, 0, 0, outWidth, outHeight);
    ctx.save();
    ctx.beginPath();
    if (direction === "right") {
      ctx.rect(0, 0, outWidth * p, outHeight);
    } else if (direction === "up") {
      ctx.rect(0, outHeight * (1 - p), outWidth, outHeight * p);
    } else if (direction === "down") {
      ctx.rect(0, 0, outWidth, outHeight * p);
    } else {
      ctx.rect(outWidth * (1 - p), 0, outWidth * p, outHeight);
    }
    ctx.clip();
    drawCoverImage(ctx, toSource, toW, toH, 0, 0, outWidth, outHeight);
    ctx.restore();

    if (type === "colour-wipe") {
      const band = Math.max(10, Math.round(Math.min(outWidth, outHeight) * 0.04));
      ctx.fillStyle = "#FACC15";
      if (direction === "right") {
        ctx.fillRect(outWidth * p - band / 2, 0, band, outHeight);
      } else if (direction === "up") {
        ctx.fillRect(0, outHeight * (1 - p) - band / 2, outWidth, band);
      } else if (direction === "down") {
        ctx.fillRect(0, outHeight * p - band / 2, outWidth, band);
      } else {
        ctx.fillRect(outWidth * (1 - p) - band / 2, 0, band, outHeight);
      }
    }
  } else if (type === "chop") {
    drawCoverImage(ctx, fromSource, fromW, fromH, 0, 0, outWidth, outHeight);
    const slant = outWidth * 0.18;
    const sweep = (outWidth + slant * 2) * p - slant;
    ctx.beginPath();
    if (direction === "right") {
      ctx.moveTo(-slant, 0);
      ctx.lineTo(sweep + slant, 0);
      ctx.lineTo(sweep, outHeight);
      ctx.lineTo(-slant, outHeight);
    } else {
      const rx = outWidth - sweep;
      ctx.moveTo(rx, 0);
      ctx.lineTo(outWidth + slant, 0);
      ctx.lineTo(outWidth + slant, outHeight);
      ctx.lineTo(rx - slant, outHeight);
    }
    ctx.closePath();
    ctx.clip();
    drawCoverImage(ctx, toSource, toW, toH, 0, 0, outWidth, outHeight);
  } else if (type === "match-move") {
    const scaleOut = 1 + 0.08 * p;
    const scaleIn = 0.92 + 0.08 * p;
    const w1 = outWidth * scaleOut;
    const h1 = outHeight * scaleOut;
    const w2 = outWidth * scaleIn;
    const h2 = outHeight * scaleIn;
    ctx.globalAlpha = 1 - p;
    drawCoverImage(
      ctx,
      fromSource,
      fromW,
      fromH,
      (outWidth - w1) / 2 + vec.x * 24 * p,
      (outHeight - h1) / 2 + vec.y * 24 * p,
      w1,
      h1
    );
    ctx.globalAlpha = p;
    drawCoverImage(
      ctx,
      toSource,
      toW,
      toH,
      (outWidth - w2) / 2 - vec.x * 24 * (1 - p),
      (outHeight - h2) / 2 - vec.y * 24 * (1 - p),
      w2,
      h2
    );
  } else if (type === "zoom-push") {
    const zoomOut = 1 + 0.25 * p;
    const zoomIn = 1.25 - 0.25 * p;
    const w1 = outWidth * zoomOut;
    const h1 = outHeight * zoomOut;
    const w2 = outWidth * zoomIn;
    const h2 = outHeight * zoomIn;
    ctx.globalAlpha = 1 - p;
    drawCoverImage(ctx, fromSource, fromW, fromH, (outWidth - w1) / 2, (outHeight - h1) / 2, w1, h1);
    ctx.globalAlpha = p;
    drawCoverImage(
      ctx,
      toSource,
      toW,
      toH,
      (outWidth - w2) / 2 - vec.x * 40 * (1 - p),
      (outHeight - h2) / 2 - vec.y * 40 * (1 - p),
      w2,
      h2
    );
  } else {
    drawCoverImage(ctx, p < 0.5 ? fromSource : toSource, p < 0.5 ? fromW : toW, p < 0.5 ? fromH : toH, 0, 0, outWidth, outHeight);
  }

  ctx.restore();
}
