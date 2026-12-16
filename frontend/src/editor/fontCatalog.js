export const DEFAULT_TEXT_FONT = {
  fontFamily: "Inter",
  fontWeight: "700",
  fontStyle: "normal",
};

export const FONT_CATEGORIES = ["All", "Sans", "Display", "Serif", "Mono", "Script"];

export const FONT_WEIGHT_OPTIONS = [
  { value: "400", label: "400", title: "Regular" },
  { value: "600", label: "600", title: "SemiBold" },
  { value: "700", label: "700", title: "Bold" },
  { value: "800", label: "800", title: "ExtraBold" },
];

export const FONT_CATALOG = [
  // Sans
  {
    name: "Inter",
    category: "Sans",
    weights: ["400", "600", "700", "800"],
    hasItalic: true,
    fallback: "system-ui, -apple-system, sans-serif",
  },
  {
    name: "Roboto",
    category: "Sans",
    weights: ["400", "700"],
    hasItalic: true,
    fallback: "system-ui, -apple-system, sans-serif",
  },
  {
    name: "Poppins",
    category: "Sans",
    weights: ["400", "600", "700", "800"],
    hasItalic: true,
    fallback: "system-ui, sans-serif",
  },
  {
    name: "Montserrat",
    category: "Sans",
    weights: ["400", "600", "700", "800"],
    hasItalic: true,
    fallback: "system-ui, sans-serif",
  },
  // Display
  {
    name: "Bebas Neue",
    category: "Display",
    weights: ["400"],
    hasItalic: false,
    fallback: "Impact, Haettenschweiler, sans-serif",
  },
  {
    name: "Oswald",
    category: "Display",
    weights: ["400", "600", "700"],
    hasItalic: false,
    fallback: "system-ui, sans-serif",
  },
  {
    name: "Anton",
    category: "Display",
    weights: ["400"],
    hasItalic: false,
    fallback: "Impact, sans-serif",
  },
  {
    name: "Archivo Black",
    category: "Display",
    weights: ["400"],
    hasItalic: false,
    fallback: "system-ui, sans-serif",
  },
  // Serif
  {
    name: "Playfair Display",
    category: "Serif",
    weights: ["400", "600", "700", "800"],
    hasItalic: true,
    fallback: "Georgia, serif",
  },
  {
    name: "Merriweather",
    category: "Serif",
    weights: ["400", "700"],
    hasItalic: true,
    fallback: "Georgia, serif",
  },
  // Mono
  {
    name: "JetBrains Mono",
    category: "Mono",
    weights: ["400", "600", "700", "800"],
    hasItalic: true,
    fallback: "ui-monospace, SFMono-Regular, monospace",
  },
  {
    name: "Fira Code",
    category: "Mono",
    weights: ["400", "600", "700"],
    hasItalic: false,
    fallback: "ui-monospace, SFMono-Regular, monospace",
  },
  // Script
  {
    name: "Caveat",
    category: "Script",
    weights: ["400", "600", "700"],
    hasItalic: false,
    fallback: "cursive",
  },
  {
    name: "Patrick Hand",
    category: "Script",
    weights: ["400"],
    hasItalic: false,
    fallback: "cursive",
  },
].map((entry) => ({
  ...entry,
  cssFamily: `"${entry.name}", ${entry.fallback}`,
}));

export function getFontEntry(fontFamily) {
  return FONT_CATALOG.find((f) => f.name === fontFamily) || FONT_CATALOG[0];
}

export function resolveFontWeight(fontFamily, desiredWeight = DEFAULT_TEXT_FONT.fontWeight) {
  const entry = getFontEntry(fontFamily);
  const str = String(desiredWeight || DEFAULT_TEXT_FONT.fontWeight);
  if (entry.weights.includes(str)) return str;
  const targetNum = Number(str) || 700;
  let best = entry.weights[0];
  let bestDiff = Math.abs(Number(best) - targetNum);
  for (const w of entry.weights) {
    const diff = Math.abs(Number(w) - targetNum);
    if (diff < bestDiff) {
      best = w;
      bestDiff = diff;
    }
  }
  return best;
}

export function buildCanvasFontString({ fontFamily, fontWeight, fontStyle, fontSize }) {
  const entry = getFontEntry(fontFamily);
  const safeWeight = resolveFontWeight(entry.name, fontWeight);
  const safeStyle = fontStyle === "italic" ? "italic" : "normal";
  const safeSize = Math.max(8, Math.round(Number(fontSize) || 32));
  return `${safeStyle} ${safeWeight} ${safeSize}px ${entry.cssFamily}`;
}

export async function ensureFontLoaded(fontFamily, fontWeight = "700", fontStyle = "normal") {
  if (typeof document === "undefined" || !document.fonts?.load) return;
  const entry = getFontEntry(fontFamily);
  const safeWeight = resolveFontWeight(entry.name, fontWeight);
  const safeStyle = fontStyle === "italic" ? "italic" : "normal";
  try {
    await document.fonts.load(`${safeStyle} ${safeWeight} 24px "${entry.name}"`);
  } catch {
    // Ignore font load failures; fallback stack still renders
  }
}
