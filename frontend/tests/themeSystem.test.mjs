import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_THEME_PREF,
  THEME_PRESETS,
  buildThemeCssVars,
  getAccessibleContrastText,
  getContrastRatio,
  getUserThemeStorageKey,
  isValidHex,
  normalizeHex,
  sanitizeThemePref,
  validateThemeContrast,
} from "../src/theme/themes.js";

test("all 10 required preset themes exist with exact accent hex values", () => {
  const expected = {
    "Midnight Gold": "#F5D66E",
    "Ocean Blue": "#3B82F6",
    "Royal Purple": "#A78BFA",
    "Rose Pink": "#F472B6",
    "Emerald Green": "#34D399",
    "Crimson Red": "#F87171",
    "Cyber Cyan": "#22D3EE",
    "Sunset Orange": "#FB923C",
    Lavender: "#C4B5FD",
    "Silver Grey": "#A1A1AA",
  };
  assert.equal(THEME_PRESETS.length, 10);
  for (const [name, hex] of Object.entries(expected)) {
    const found = THEME_PRESETS.find((t) => t.name === name);
    assert.ok(found, `Missing preset theme: ${name}`);
    assert.equal(found.accent.toUpperCase(), hex);
  }
});

test("HEX validator normalizes valid colors and rejects invalid values", () => {
  assert.equal(normalizeHex("#f5d66e"), "#F5D66E");
  assert.equal(normalizeHex("3b82f6"), "#3B82F6");
  assert.equal(normalizeHex("#0af"), "#00AAFF");
  assert.equal(isValidHex("#22D3EE"), true);
  assert.equal(isValidHex("not-a-color"), false);
  assert.equal(isValidHex("#12345"), false);
  assert.equal(isValidHex(""), false);
});

test("all 10 presets pass ALL 10 WCAG AA (>= 4.5:1) contrast checks in BOTH Dark and Light modes", () => {
  for (const mode of ["dark", "light"]) {
    for (const preset of THEME_PRESETS) {
      const audit = validateThemeContrast({ themeId: preset.id, mode });
      assert.equal(
        audit.valid,
        true,
        `${preset.name} (${mode}) failed contrast audit: ${audit.warnings.join("; ")}`
      );
      for (const check of audit.checks) {
        assert.ok(
          check.pass,
          `${preset.name} (${mode}) ${check.name}: ${check.ratio}:1 < ${check.min}:1`
        );
      }
    }
  }
});

test("edge-case custom HEX accents pass ALL 10 WCAG AA contrast checks in Dark and Light modes", () => {
  const customColors = ["#000000", "#FFFFFF", "#1E3A8A", "#FEF08A", "#7C3AED", "#7F1D1D", "#065F46", "#808080"];
  for (const mode of ["dark", "light"]) {
    for (const customAccent of customColors) {
      const audit = validateThemeContrast({ themeId: "custom", mode, customAccent });
      assert.equal(
        audit.valid,
        true,
        `Custom ${customAccent} (${mode}) failed contrast audit: ${audit.warnings.join("; ")}`
      );
    }
  }
});

test("buildThemeCssVars exposes all required semantic variables", () => {
  const requiredVars = [
    "--app-background",
    "--surface-background",
    "--card-background",
    "--primary-text",
    "--secondary-text",
    "--muted-text",
    "--accent-color",
    "--accent-foreground",
    "--accent-hover",
    "--accent-muted",
    "--button-background",
    "--button-text",
    "--input-background",
    "--input-text",
    "--placeholder-text",
    "--border-color",
    "--focus-ring",
    "--success-color",
    "--warning-color",
    "--error-color",
  ];
  for (const mode of ["dark", "light"]) {
    const vars = buildThemeCssVars({ themeId: "ocean-blue", mode });
    for (const v of requiredVars) {
      assert.ok(vars[v], `Missing ${v} in ${mode} mode`);
    }
  }
});

test("accent foreground selection picks dark text for bright colors and light text for dark colors", () => {
  assert.equal(getAccessibleContrastText("#F5D66E"), "#0A0A0A"); // Light gold -> dark text
  assert.equal(getAccessibleContrastText("#F472B6"), "#0A0A0A"); // Rose pink -> dark text
  assert.equal(getAccessibleContrastText("#22D3EE"), "#0A0A0A"); // Cyber cyan -> dark text
  assert.equal(getAccessibleContrastText("#1E3A8A"), "#FFFFFF"); // Dark blue -> white text
  assert.equal(getAccessibleContrastText("#581C87"), "#FFFFFF"); // Dark purple -> white text
  assert.equal(getAccessibleContrastText("#064E3B"), "#FFFFFF"); // Dark green -> white text
  assert.ok(getContrastRatio("#3B82F6", getAccessibleContrastText("#3B82F6")) >= 4.5);
});

test("sanitizeThemePref falls back cleanly and per-user storage keys stay isolated", () => {
  assert.deepEqual(sanitizeThemePref({ themeId: "bad", mode: "neon" }), DEFAULT_THEME_PREF);
  assert.deepEqual(sanitizeThemePref({ themeId: "custom", mode: "light", customAccent: "invalid" }), {
    themeId: "midnight-gold",
    mode: "light",
    customAccent: null,
  });
  assert.deepEqual(sanitizeThemePref({ themeId: "custom", mode: "system", customAccent: "#0af" }), {
    themeId: "custom",
    mode: "system",
    customAccent: "#00AAFF",
  });
  assert.notEqual(getUserThemeStorageKey("user-a"), getUserThemeStorageKey("user-b"));
  assert.equal(getUserThemeStorageKey(null), "vr_theme_pref");
});
