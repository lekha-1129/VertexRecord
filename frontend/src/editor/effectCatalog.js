export const MIN_EFFECT_DURATION = 0.2;

export const EFFECT_PRESETS = [
  // Filters
  {
    id: "crisp",
    name: "Crisp / Clarity",
    shortName: "Crisp",
    kind: "filter",
    description: "Sharpens UI contrast & readability",
    defaultIntensity: 0.7,
  },
  {
    id: "warm",
    name: "Warm / Golden",
    shortName: "Warm",
    kind: "filter",
    description: "Warm golden tone & soft contrast",
    defaultIntensity: 0.7,
  },
  {
    id: "cool",
    name: "Cool / Tech",
    shortName: "Cool",
    kind: "filter",
    description: "Cool slate tint & crisp contrast",
    defaultIntensity: 0.7,
  },
  {
    id: "dim",
    name: "Dim / Spotlight Backdrop",
    shortName: "Dim",
    kind: "filter",
    description: "Dims video so text & callouts pop",
    defaultIntensity: 0.65,
  },
  {
    id: "punch",
    name: "High Contrast / Punch",
    shortName: "Punch",
    kind: "filter",
    description: "Bold contrast & vibrant colors",
    defaultIntensity: 0.7,
  },
  {
    id: "cinematic",
    name: "Cinematic / Teal-Orange",
    shortName: "Cinematic",
    kind: "filter",
    description: "Balanced filmic color grade",
    defaultIntensity: 0.75,
  },
  {
    id: "grayscale",
    name: "Grayscale / B&W",
    shortName: "B&W",
    kind: "filter",
    description: "Monochrome focus",
    defaultIntensity: 1.0,
  },
  {
    id: "retro",
    name: "Retro / Vintage",
    shortName: "Retro",
    kind: "filter",
    description: "Faded shadows & warm cast",
    defaultIntensity: 0.75,
  },
  // Effects
  {
    id: "zoom",
    name: "Smooth Zoom / Focus Pan",
    shortName: "Zoom",
    kind: "effect",
    description: "Ease-in/out zoom onto a focal point",
    defaultIntensity: 1.0,
    defaultZoomScale: 1.35,
    defaultFocusX: 0.5,
    defaultFocusY: 0.5,
  },
  {
    id: "vignette",
    name: "Vignette",
    shortName: "Vignette",
    kind: "effect",
    description: "Darkens frame edges for focus",
    defaultIntensity: 0.7,
    defaultSoftness: 0.55,
  },
  {
    id: "bloom",
    name: "Soft Glow / Bloom",
    shortName: "Bloom",
    kind: "effect",
    description: "Gentle highlight bloom",
    defaultIntensity: 0.55,
    defaultSoftness: 0.5,
  },
];

export function getEffectPreset(presetId) {
  return EFFECT_PRESETS.find((p) => p.id === presetId) || EFFECT_PRESETS[0];
}

export function createEffectSegmentDefaults(presetId = "crisp", startTime = 0, endTime = 4) {
  const preset = getEffectPreset(presetId);
  return {
    presetId: preset.id,
    name: preset.name,
    kind: preset.kind,
    intensity: preset.defaultIntensity ?? 0.7,
    zoomScale: preset.defaultZoomScale ?? 1.35,
    focusX: preset.defaultFocusX ?? 0.5,
    focusY: preset.defaultFocusY ?? 0.5,
    softness: preset.defaultSoftness ?? 0.5,
    startTime: Number(Math.max(0, startTime).toFixed(2)),
    endTime: Number(Math.max(startTime + MIN_EFFECT_DURATION, endTime).toFixed(2)),
  };
}

export function buildFilterCssForSegment(seg) {
  const i = Math.max(0, Math.min(1, Number(seg?.intensity) ?? 0.7));
  switch (seg?.presetId) {
    case "crisp":
      return `contrast(${(1 + 0.28 * i).toFixed(3)}) brightness(${(1 + 0.06 * i).toFixed(3)}) saturate(${(1 + 0.14 * i).toFixed(3)})`;
    case "warm":
      return `sepia(${(0.32 * i).toFixed(3)}) saturate(${(1 + 0.24 * i).toFixed(3)}) brightness(${(1 + 0.04 * i).toFixed(3)}) contrast(${(1 + 0.08 * i).toFixed(3)})`;
    case "cool":
      return `hue-rotate(${(-12 * i).toFixed(2)}deg) saturate(${(1 + 0.1 * i).toFixed(3)}) contrast(${(1 + 0.16 * i).toFixed(3)})`;
    case "dim":
      return `brightness(${(1 - 0.48 * i).toFixed(3)}) saturate(${(1 - 0.45 * i).toFixed(3)})`;
    case "punch":
      return `contrast(${(1 + 0.48 * i).toFixed(3)}) saturate(${(1 + 0.36 * i).toFixed(3)})`;
    case "cinematic":
      return `contrast(${(1 + 0.22 * i).toFixed(3)}) saturate(${(1 + 0.15 * i).toFixed(3)}) sepia(${(0.14 * i).toFixed(3)})`;
    case "grayscale":
      return `grayscale(${i.toFixed(3)}) contrast(${(1 + 0.14 * i).toFixed(3)})`;
    case "retro":
      return `sepia(${(0.45 * i).toFixed(3)}) contrast(${(1 - 0.12 * i).toFixed(3)}) brightness(${(1 + 0.06 * i).toFixed(3)}) saturate(${(1 - 0.2 * i).toFixed(3)})`;
    default:
      return "";
  }
}

export function computeSmoothZoomRect(srcRect, seg, editedTime) {
  const dur = Math.max(0.05, seg.endTime - seg.startTime);
  const local = Math.max(0, Math.min(dur, editedTime - seg.startTime));
  const ramp = Math.min(0.45, dur * 0.25);
  let ease = 1;
  if (local < ramp) {
    const t = local / ramp;
    ease = t * t * (3 - 2 * t);
  } else if (local > dur - ramp) {
    const t = (dur - local) / ramp;
    ease = t * t * (3 - 2 * t);
  }

  const intensity = Math.max(0, Math.min(1, Number(seg.intensity) ?? 1));
  const targetScale = Math.max(1, Math.min(2.5, Number(seg.zoomScale) || 1.35));
  const activeScale = 1 + (targetScale - 1) * intensity * ease;
  if (activeScale <= 1.001) return srcRect;

  const fx = Math.max(0, Math.min(1, Number(seg.focusX) ?? 0.5));
  const fy = Math.max(0, Math.min(1, Number(seg.focusY) ?? 0.5));
  const sw = srcRect.sw / activeScale;
  const sh = srcRect.sh / activeScale;
  const cx = srcRect.sx + fx * srcRect.sw;
  const cy = srcRect.sy + fy * srcRect.sh;
  const sx = Math.max(srcRect.sx, Math.min(srcRect.sx + srcRect.sw - sw, cx - sw / 2));
  const sy = Math.max(srcRect.sy, Math.min(srcRect.sy + srcRect.sh - sh, cy - sh / 2));

  return { sx, sy, sw, sh };
}
