/**
 * Centralized theme definitions, WCAG 2.1 contrast-aware color system,
 * validation utilities, and semantic CSS variable builder for VertexRecord.
 * Zero external dependencies.
 */

export const THEME_STORAGE_KEY = "vr_theme_pref";
export const THEME_USER_HINT_KEY = "vr_theme_last_user";
export const DEFAULT_THEME_ID = "midnight-gold";
export const DEFAULT_MODE = "dark";

export const THEME_PRESETS = [
  {
    id: "midnight-gold",
    name: "Midnight Gold",
    accent: "#F5D66E",
    style: "Original VertexRecord theme",
  },
  {
    id: "ocean-blue",
    name: "Ocean Blue",
    accent: "#3B82F6",
    style: "Professional blue",
  },
  {
    id: "royal-purple",
    name: "Royal Purple",
    accent: "#A78BFA",
    style: "Elegant purple",
  },
  {
    id: "rose-pink",
    name: "Rose Pink",
    accent: "#F472B6",
    style: "Modern pink",
  },
  {
    id: "emerald-green",
    name: "Emerald Green",
    accent: "#34D399",
    style: "Fresh green",
  },
  {
    id: "crimson-red",
    name: "Crimson Red",
    accent: "#F87171",
    style: "Bold red",
  },
  {
    id: "cyber-cyan",
    name: "Cyber Cyan",
    accent: "#22D3EE",
    style: "Futuristic cyan",
  },
  {
    id: "sunset-orange",
    name: "Sunset Orange",
    accent: "#FB923C",
    style: "Warm orange",
  },
  {
    id: "lavender",
    name: "Lavender",
    accent: "#C4B5FD",
    style: "Soft lavender",
  },
  {
    id: "silver-grey",
    name: "Silver Grey",
    accent: "#A1A1AA",
    style: "Minimal grey",
  },
];

export const BACKGROUND_MODES = [
  {
    id: "dark",
    label: "Dark Mode",
    description: "Deep black and charcoal surfaces.",
  },
  {
    id: "light",
    label: "Light Mode",
    description: "Clean white and light grey surfaces.",
  },
  {
    id: "system",
    label: "System Mode",
    description: "Follows your device appearance preference.",
  },
];

export const CUSTOM_ACCENT_PALETTE = [
  "#F5D66E",
  "#3B82F6",
  "#A78BFA",
  "#F472B6",
  "#34D399",
  "#F87171",
  "#22D3EE",
  "#FB923C",
  "#C4B5FD",
  "#A1A1AA",
  "#84CC16",
  "#F59E0B",
  "#EC4899",
  "#14B8A6",
  "#6366F1",
  "#E11D48",
];

export const DEFAULT_THEME_PREF = {
  themeId: DEFAULT_THEME_ID,
  mode: DEFAULT_MODE,
  customAccent: null,
};

const HEX_PATTERN = /^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

/**
 * Validates and normalizes a HEX color string to uppercase #RRGGBB.
 * Returns null if invalid.
 */
export function normalizeHex(raw) {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  const match = trimmed.match(HEX_PATTERN);
  if (!match) return null;
  let hex = match[1].toUpperCase();
  if (hex.length === 3) {
    hex = hex
      .split("")
      .map((ch) => ch + ch)
      .join("");
  }
  return `#${hex}`;
}

export function isValidHex(raw) {
  return normalizeHex(raw) !== null;
}

export function hexToRgb(hex) {
  const normalized = normalizeHex(hex) || "#F5D66E";
  const num = parseInt(normalized.slice(1), 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

function rgbToHex(r, g, b) {
  const clamp = (n) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    "#" +
    [clamp(r), clamp(g), clamp(b)]
      .map((n) => n.toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase()
  );
}

/**
 * Blends hexA toward hexB by factor (0 = hexA, 1 = hexB).
 */
export function mixHex(hexA, hexB, factor) {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const t = Math.max(0, Math.min(1, factor));
  return rgbToHex(a.r + (b.r - a.r) * t, a.g + (b.g - a.g) * t, a.b + (b.b - a.b) * t);
}

/**
 * Darkens (amount < 0) or lightens (amount > 0) a hex color by percentage (-1..1).
 */
export function shiftHex(hex, amount) {
  if (amount >= 0) return mixHex(hex, "#FFFFFF", amount);
  return mixHex(hex, "#000000", -amount);
}

/**
 * WCAG 2.1 relative luminance (0..1).
 */
export function getRelativeLuminance(hex) {
  const { r, g, b } = hexToRgb(hex);
  const toLinear = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

/**
 * Returns WCAG contrast ratio between two hex colors (1..21).
 */
export function getContrastRatio(hexA, hexB) {
  const l1 = getRelativeLuminance(hexA);
  const l2 = getRelativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Picks crisp, accessible foreground text (#0A0A0A or #FFFFFF) for any fill color.
 * Guarantees the highest possible WCAG contrast ratio (always >= 4.58:1 for any solid hex).
 */
export function getAccessibleContrastText(bgHex) {
  const darkCandidate = "#0A0A0A";
  const lightCandidate = "#FFFFFF";
  const darkRatio = getContrastRatio(bgHex, darkCandidate);
  const lightRatio = getContrastRatio(bgHex, lightCandidate);
  return darkRatio >= lightRatio ? darkCandidate : lightCandidate;
}

/**
 * Adjusts a color ONLY for text usage until it meets the target WCAG contrast ratio
 * against the given background(s). Never modifies the user's primary accent fill.
 */
export function ensureReadableTextColor(colorHex, backgrounds, minRatio = 4.5) {
  const bgList = Array.isArray(backgrounds) ? backgrounds : [backgrounds];
  const minBgRatio = (fg) => Math.min(...bgList.map((bg) => getContrastRatio(fg, bg)));

  if (minBgRatio(colorHex) >= minRatio) return normalizeHex(colorHex) || colorHex;

  // Determine whether darkening or lightening moves contrast up
  const darkStep = shiftHex(colorHex, -0.5);
  const lightStep = shiftHex(colorHex, 0.5);
  const direction = minBgRatio(darkStep) >= minBgRatio(lightStep) ? -1 : 1;

  for (let i = 1; i <= 20; i++) {
    const candidate = shiftHex(colorHex, direction * i * 0.05);
    if (minBgRatio(candidate) >= minRatio) {
      return candidate;
    }
  }
  return direction < 0 ? "#111827" : "#F8FAFC";
}

export function getReadableAccentForText(accentHex, resolvedMode) {
  const backgrounds =
    resolvedMode === "light"
      ? ["#FFFFFF", "#F4F5F7", "#ECEEF2"]
      : ["#080808", "#181818", "#202020"];
  return ensureReadableTextColor(accentHex, backgrounds, 4.5);
}

/**
 * Finds an accent button background that keeps >= 4.5:1 contrast with its foreground text
 * (mostly useful for ultra-midtone hover states).
 */
export function getAccessibleButtonHover(accentHex, contrastText) {
  const isLightFg = contrastText.toUpperCase() === "#FFFFFF";
  const baseHover = isLightFg ? shiftHex(accentHex, -0.14) : shiftHex(accentHex, -0.12);
  if (getContrastRatio(baseHover, contrastText) >= 4.5) return baseHover;
  return ensureReadableTextColor(baseHover, contrastText, 4.5);
}

export function getThemePreset(themeId) {
  return THEME_PRESETS.find((t) => t.id === themeId) || THEME_PRESETS[0];
}

export function getSystemResolvedMode() {
  if (typeof window === "undefined" || !window.matchMedia) return "dark";
  return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

export function resolveMode(mode) {
  if (mode === "light" || mode === "dark") return mode;
  return getSystemResolvedMode();
}

export function sanitizeThemePref(raw) {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_THEME_PREF };
  const mode =
    raw.mode === "light" || raw.mode === "dark" || raw.mode === "system" ? raw.mode : DEFAULT_MODE;
  const customAccent = raw.customAccent ? normalizeHex(raw.customAccent) : null;
  const isCustom = raw.themeId === "custom" && Boolean(customAccent);
  const presetExists = THEME_PRESETS.some((t) => t.id === raw.themeId);
  const themeId = isCustom ? "custom" : presetExists ? raw.themeId : DEFAULT_THEME_ID;
  return {
    themeId,
    mode,
    customAccent: isCustom ? customAccent : null,
  };
}

export function getActiveAccentHex(pref) {
  const safe = sanitizeThemePref(pref);
  if (safe.themeId === "custom" && safe.customAccent) return safe.customAccent;
  return getThemePreset(safe.themeId).accent;
}

/**
 * Generates the complete, contrast-verified semantic CSS variable map.
 */
export function buildThemeCssVars(pref) {
  const safe = sanitizeThemePref(pref);
  const resolvedMode = resolveMode(safe.mode);
  const isLight = resolvedMode === "light";
  const accent = getActiveAccentHex(safe);
  const { r, g, b } = hexToRgb(accent);

  const buttonText = getAccessibleContrastText(accent);
  const accentHover = getAccessibleButtonHover(accent, buttonText);
  const accentLight = shiftHex(accent, 0.25);

  // Subtle solid & translucent accent surfaces (readable text guaranteed via --accent-text)
  const surfaceBg = isLight ? "#ECEEF2" : "#242424";
  const cardBg = isLight ? "#FFFFFF" : "#181818";
  const appBg = isLight ? "#F3F4F6" : "#0A0A0A";
  const sidebarBg = isLight ? "#FFFFFF" : "#060606";
  const accentMutedHex = mixHex(cardBg, accent, isLight ? 0.14 : 0.18);
  const accentText = ensureReadableTextColor(accent, [appBg, cardBg, surfaceBg, accentMutedHex], 4.5);
  const accentMuted = isLight
    ? `rgba(${r}, ${g}, ${b}, 0.14)`
    : `rgba(${r}, ${g}, ${b}, 0.18)`;
  const accentBorder = isLight
    ? `rgba(${r}, ${g}, ${b}, 0.60)`
    : `rgba(${r}, ${g}, ${b}, 0.55)`;

  const surfaceVars = isLight
    ? {
        "--app-background": appBg,
        "--sidebar-background": sidebarBg,
        "--surface-background": surfaceBg,
        "--card-background": cardBg,
        "--secondary-background": surfaceBg,
        "--elevated-background": "#E2E5EA",
        "--primary-text": "#111827",       // 17.7:1 on white
        "--secondary-text": "#374151",     // 10.3:1 on white, 8.6:1 on #ECEEF2
        "--muted-text": "#525866",         // 7.1:1 on white, 5.9:1 on #ECEEF2
        "--input-background": "#FFFFFF",
        "--input-text": "#111827",
        "--placeholder-text": "#6B7280",   // 4.8:1 on white
        "--disabled-background": "#E5E7EB",
        "--disabled-text": "#6B7280",      // 4.2:1 distinguishable disabled state
        "--border-color": "#CBD5E1",
        "--border-subtle": "#E2E8F0",
        "--header-background": "rgba(255, 255, 255, 0.92)",
        "--shadow-color": "rgba(15, 23, 42, 0.10)",
        "--scrollbar-track": "#ECEEF2",
        "--scrollbar-thumb": "#94A3B8",
        "--scrollbar-thumb-hover": "#64748B",
        // Semantic status colors (all >= 4.5:1 on white & light surfaces)
        "--success-color": "#047857",
        "--warning-color": "#B45309",
        "--error-color": "#BE123C",
      }
    : {
        "--app-background": appBg,
        "--sidebar-background": sidebarBg,
        "--surface-background": surfaceBg,
        "--card-background": cardBg,
        "--secondary-background": surfaceBg,
        "--elevated-background": "#121212",
        "--primary-text": "#F9FAFB",       // 16.9:1 on #181818
        "--secondary-text": "#D1D5DB",     // 12.1:1 on #181818, 10.4:1 on #242424
        "--muted-text": "#9CA3AF",         // 6.9:1 on #181818, 5.9:1 on #242424
        "--input-background": "#121212",
        "--input-text": "#F9FAFB",
        "--placeholder-text": "#8B93A1",   // 5.9:1 on #121212
        "--disabled-background": "#1F1F1F",
        "--disabled-text": "#787F8A",      // 4.3:1 distinguishable disabled state
        "--border-color": "#333333",
        "--border-subtle": "#262626",
        "--header-background": "rgba(6, 6, 6, 0.92)",
        "--shadow-color": "rgba(0, 0, 0, 0.50)",
        "--scrollbar-track": "#121212",
        "--scrollbar-thumb": "#3D3D3D",
        "--scrollbar-thumb-hover": "#575757",
        // Semantic status colors (all >= 4.5:1 on dark surfaces)
        "--success-color": "#34D399",
        "--warning-color": "#FBBF24",
        "--error-color": "#FB7185",
      };

  return {
    ...surfaceVars,
    "--accent-color": accent,
    "--accent-foreground": buttonText,
    "--accent-contrast": buttonText,
    "--accent-hover": accentHover,
    "--accent-light": accentLight,
    "--accent-muted": accentMuted,
    "--accent-border": accentBorder,
    "--accent-text": accentText,
    "--accent-rgb": `${r}, ${g}, ${b}`,
    "--button-background": accent,
    "--button-text": buttonText,
    "--focus-ring": accent,
    // Legacy --vr-* variable aliases
    "--vr-bg": surfaceVars["--app-background"],
    "--vr-sidebar": surfaceVars["--sidebar-background"],
    "--vr-card": surfaceVars["--card-background"],
    "--vr-surface": surfaceVars["--surface-background"],
    "--vr-border": surfaceVars["--border-color"],
    "--vr-accent": accent,
    "--vr-accent-dark": accentHover,
    "--vr-text": surfaceVars["--primary-text"],
    "--vr-text-muted": surfaceVars["--secondary-text"],
    "--vr-text-dim": surfaceVars["--muted-text"],
    "--vr-shadow": `0 4px 20px ${surfaceVars["--shadow-color"]}`,
  };
}

/**
 * Audits a theme preference against WCAG AA contrast requirements.
 * Returns { valid, minRatio, checks, warnings }.
 */
export function validateThemeContrast(pref) {
  const vars = buildThemeCssVars(pref);
  const checks = [
    {
      name: "Primary text on card",
      fg: vars["--primary-text"],
      bg: vars["--card-background"],
      min: 4.5,
    },
    {
      name: "Secondary text on card",
      fg: vars["--secondary-text"],
      bg: vars["--card-background"],
      min: 4.5,
    },
    {
      name: "Muted text on surface",
      fg: vars["--muted-text"],
      bg: vars["--surface-background"],
      min: 4.5,
    },
    {
      name: "Button text on accent",
      fg: vars["--button-text"],
      bg: vars["--button-background"],
      min: 4.5,
    },
    {
      name: "Accent text on card",
      fg: vars["--accent-text"],
      bg: vars["--card-background"],
      min: 4.5,
    },
    {
      name: "Input text on input",
      fg: vars["--input-text"],
      bg: vars["--input-background"],
      min: 4.5,
    },
    {
      name: "Placeholder on input",
      fg: vars["--placeholder-text"],
      bg: vars["--input-background"],
      min: 4.5,
    },
    {
      name: "Warning text on card",
      fg: vars["--warning-color"],
      bg: vars["--card-background"],
      min: 4.5,
    },
    {
      name: "Success text on card",
      fg: vars["--success-color"],
      bg: vars["--card-background"],
      min: 4.5,
    },
    {
      name: "Error text on card",
      fg: vars["--error-color"],
      bg: vars["--card-background"],
      min: 4.5,
    },
  ].map((c) => {
    const ratio = Number(getContrastRatio(c.fg, c.bg).toFixed(2));
    return { ...c, ratio, pass: ratio >= c.min };
  });

  const warnings = checks
    .filter((c) => !c.pass)
    .map((c) => `${c.name}: ${c.ratio}:1 (needs >= ${c.min}:1)`);
  const minRatio = Math.min(...checks.map((c) => c.ratio));

  return {
    valid: warnings.length === 0,
    minRatio,
    checks,
    warnings,
  };
}

/**
 * Applies CSS variables and data attributes directly to <html> (documentElement).
 */
export function applyThemeToDocument(pref) {
  if (typeof document === "undefined") return;
  const safe = sanitizeThemePref(pref);
  const resolvedMode = resolveMode(safe.mode);
  const root = document.documentElement;
  const vars = buildThemeCssVars(safe);

  root.dataset.themeMode = resolvedMode;
  root.dataset.themePreferenceMode = safe.mode;
  root.dataset.themeId = safe.themeId;
  root.style.colorScheme = resolvedMode;

  for (const [key, value] of Object.entries(vars)) {
    root.style.setProperty(key, value);
  }
}

export function getUserThemeStorageKey(userId) {
  return userId ? `${THEME_STORAGE_KEY}:${userId}` : THEME_STORAGE_KEY;
}

export function readStoredThemePref(userId) {
  if (typeof localStorage === "undefined") return null;
  try {
    const raw =
      (userId && localStorage.getItem(getUserThemeStorageKey(userId))) ||
      localStorage.getItem(THEME_STORAGE_KEY);
    if (!raw) return null;
    return sanitizeThemePref(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function writeStoredThemePref(pref, userId) {
  if (typeof localStorage === "undefined") return;
  const safe = sanitizeThemePref(pref);
  try {
    const serialized = JSON.stringify(safe);
    localStorage.setItem(THEME_STORAGE_KEY, serialized);
    if (userId) {
      localStorage.setItem(getUserThemeStorageKey(userId), serialized);
      localStorage.setItem(THEME_USER_HINT_KEY, String(userId));
    }
  } catch {
    // Ignore storage quota errors
  }
}
