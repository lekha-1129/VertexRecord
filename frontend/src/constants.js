// bitrate in bits per second, tuned for crisp screen text & UI clarity at 30 fps
export const QUALITIES = [
  { id: "144p", label: "144p", w: 256, h: 144, bitrate: 250_000, tag: "Tiny file" },
  { id: "240p", label: "240p", w: 426, h: 240, bitrate: 650_000, tag: "Very low" },
  { id: "480p", label: "480p", w: 854, h: 480, bitrate: 1_800_000, tag: "Standard" },
  { id: "720p", label: "720p", w: 1280, h: 720, bitrate: 4_500_000, tag: "HD" },
  { id: "1080p", label: "1080p", w: 1920, h: 1080, bitrate: 8_000_000, tag: "Full HD" },
  { id: "2k", label: "2K", w: 2560, h: 1440, bitrate: 16_000_000, tag: "QHD" },
  { id: "4k", label: "4K", w: 3840, h: 2160, bitrate: 32_000_000, tag: "Ultra HD" },
];

// Recording frame rate options. 30 FPS is the default and the only rate the
// legacy pipeline guaranteed. Higher rates are attempted where the browser /
// display / capture pipeline can sustain them; 120 FPS is experimental.
export const FPS_OPTIONS = [
  { id: "15", fps: 15, label: "15", tag: "Low" },
  { id: "30", fps: 30, label: "30", tag: "Standard" },
  { id: "60", fps: 60, label: "60", tag: "Smooth" },
  { id: "120", fps: 120, label: "120", tag: "Ultra · experimental", experimental: true },
];

export const fpsLabel = (fpsId) => {
  const o = FPS_OPTIONS.find((f) => f.id === fpsId);
  return o ? o.label : "30";
};

export const fmtDuration = (s) => {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const p = (n) => String(n).padStart(2, "0");
  return h ? `${h}:${p(m)}:${p(sec)}` : `${p(m)}:${p(sec)}`;
};

export const fmtBytes = (b) => {
  if (b < 1024) return `${b} B`;
  const u = ["KB", "MB", "GB"];
  let i = -1;
  do { b /= 1024; i++; } while (b >= 1024 && i < 2);
  return `${b.toFixed(1)} ${u[i]}`;
};
