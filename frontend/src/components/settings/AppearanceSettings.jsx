import { useEffect, useMemo, useState } from "react";
import {
  Check,
  Film,
  Heart,
  Home,
  Laptop,
  Library as LibraryIcon,
  Moon,
  Palette,
  RotateCcw,
  Scissors,
  Settings as SettingsIcon,
  Sparkles,
  Sun,
} from "lucide-react";
import toast from "react-hot-toast";
import { useTheme } from "../../ThemeContext";
import {
  BACKGROUND_MODES,
  CUSTOM_ACCENT_PALETTE,
  DEFAULT_THEME_PREF,
  THEME_PRESETS,
  buildThemeCssVars,
  getAccessibleContrastText,
  getActiveAccentHex,
  getContrastRatio,
  getThemePreset,
  isValidHex,
  normalizeHex,
  resolveMode,
  validateThemeContrast,
} from "../../theme/themes";
import { Button } from "../ui/Button";

const MODE_ICONS = {
  dark: Moon,
  light: Sun,
  system: Laptop,
};

const PREVIEW_NAV = [
  { id: "home", label: "Home", icon: Home },
  { id: "editor", label: "Editor", icon: Scissors },
  { id: "library", label: "Library", icon: LibraryIcon },
  { id: "favorites", label: "Favorites", icon: Heart },
  { id: "settings", label: "Settings", icon: SettingsIcon },
];

export default function AppearanceSettings() {
  const { themePref, systemMode, savingTheme, applyTheme, resetTheme } = useTheme();

  // Local draft lets users preview changes live before clicking Apply Theme
  const [draft, setDraft] = useState(themePref);
  const [hexInput, setHexInput] = useState(() => getActiveAccentHex(themePref));
  const [hexError, setHexError] = useState("");
  const [previewNav, setPreviewNav] = useState("home");

  // Keep draft synced when external preference changes (e.g. user login/logout)
  useEffect(() => {
    setDraft(themePref);
    setHexInput(getActiveAccentHex(themePref));
    setHexError("");
  }, [themePref]);

  const draftAccent = getActiveAccentHex(draft);
  const draftResolvedMode = draft.mode === "system" ? systemMode : draft.mode;
  const draftVars = useMemo(() => buildThemeCssVars(draft), [draft, systemMode]);
  const contrastText = useMemo(() => getAccessibleContrastText(draftAccent), [draftAccent]);
  const contrastRatio = useMemo(
    () => getContrastRatio(draftAccent, contrastText).toFixed(1),
    [draftAccent, contrastText]
  );
  const contrastAudit = useMemo(() => validateThemeContrast(draft), [draft, systemMode]);

  const hasChanges =
    draft.themeId !== themePref.themeId ||
    draft.mode !== themePref.mode ||
    (draft.customAccent || null) !== (themePref.customAccent || null);

  const isDefault =
    draft.themeId === DEFAULT_THEME_PREF.themeId &&
    draft.mode === DEFAULT_THEME_PREF.mode &&
    !draft.customAccent;

  const activeThemeName =
    draft.themeId === "custom" ? `Custom (${draftAccent})` : getThemePreset(draft.themeId).name;

  const selectPreset = (preset) => {
    setDraft((prev) => ({ ...prev, themeId: preset.id, customAccent: null }));
    setHexInput(preset.accent);
    setHexError("");
  };

  const selectMode = (modeId) => {
    setDraft((prev) => ({ ...prev, mode: modeId }));
  };

  const applyCustomHex = (raw) => {
    setHexInput(raw);
    const normalized = normalizeHex(raw);
    if (!normalized) {
      setHexError("Enter a valid HEX color (e.g. #3B82F6 or #F5D66E).");
      return;
    }
    setHexError("");
    setDraft((prev) => ({ ...prev, themeId: "custom", customAccent: normalized }));
  };

  const handleApply = async () => {
    if (hexError) {
      toast.error("Please enter a valid HEX color before applying.");
      return;
    }
    const result = await applyTheme(draft);
    if (result?.storage === "supabase") {
      toast.success(`Applied ${activeThemeName} (${draft.mode} mode) and synced to your account`);
    } else if (result?.warning) {
      toast.success(`Applied ${activeThemeName} locally (${result.warning})`);
    } else {
      toast.success(`Applied ${activeThemeName} (${draft.mode} mode)`);
    }
  };

  const handleReset = async () => {
    setDraft({ ...DEFAULT_THEME_PREF });
    setHexInput(getActiveAccentHex(DEFAULT_THEME_PREF));
    setHexError("");
    await resetTheme();
    toast.success("Theme reset to Midnight Gold (Dark Mode)");
  };

  return (
    <section
      aria-labelledby="appearance-themes-heading"
      className="rounded-[16px] border p-6 transition-colors duration-200"
      style={{
        backgroundColor: "var(--card-background)",
        borderColor: "var(--border-color)",
      }}
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
        <div className="flex items-center gap-3">
          <div
            className="rounded-full p-2.5"
            style={{
              backgroundColor: "var(--accent-muted)",
              color: "var(--accent-text)",
            }}
          >
            <Palette size={20} />
          </div>
          <div>
            <h2
              id="appearance-themes-heading"
              className="text-lg font-bold"
              style={{ color: "var(--primary-text)" }}
            >
              Appearance & Themes
            </h2>
            <p className="text-xs mt-0.5" style={{ color: "var(--muted-text)" }}>
              Personalize VertexRecord with preset palettes, background modes, and custom accent colors.
            </p>
          </div>
        </div>
        {hasChanges && (
          <span
            className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold"
            style={{
              backgroundColor: "var(--accent-muted)",
              color: "var(--accent-text)",
              border: "1px solid var(--accent-border)",
            }}
          >
            <Sparkles size={12} /> Previewing unsaved theme
          </span>
        )}
      </div>

      {/* 1. Background Mode */}
      <div className="mb-7">
        <h3
          className="text-xs font-bold uppercase tracking-wider mb-3"
          style={{ color: "var(--secondary-text)" }}
        >
          Background Mode
        </h3>
        <div
          role="radiogroup"
          aria-label="Background mode"
          className="grid gap-3 sm:grid-cols-3"
        >
          {BACKGROUND_MODES.map((m) => {
            const Icon = MODE_ICONS[m.id];
            const selected = draft.mode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => selectMode(m.id)}
                className="flex items-start gap-3 rounded-[12px] border p-3.5 text-left transition-all duration-200 hover:scale-[1.01] active:scale-[0.99]"
                style={{
                  backgroundColor: selected ? draftVars["--accent-muted"] : "var(--secondary-background)",
                  borderColor: selected ? draftVars["--accent-color"] : "var(--border-color)",
                }}
              >
                <div
                  className="rounded-[8px] p-2 shrink-0"
                  style={{
                    backgroundColor: selected ? draftVars["--accent-color"] : "var(--card-background)",
                    color: selected ? draftVars["--accent-contrast"] : "var(--secondary-text)",
                  }}
                >
                  <Icon size={16} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold" style={{ color: "var(--primary-text)" }}>
                      {m.label}
                    </span>
                    {selected && (
                      <Check size={14} style={{ color: draftVars["--accent-text"] }} className="shrink-0" />
                    )}
                  </div>
                  <p className="text-[11px] mt-0.5 leading-snug" style={{ color: "var(--muted-text)" }}>
                    {m.id === "system" ? `Follows OS (currently ${resolveMode("system")})` : m.description}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. Ready-made Color Themes */}
      <div className="mb-7">
        <div className="flex items-center justify-between mb-3">
          <h3
            className="text-xs font-bold uppercase tracking-wider"
            style={{ color: "var(--secondary-text)" }}
          >
            Color Themes ({THEME_PRESETS.length})
          </h3>
          <span className="text-[11px] font-medium" style={{ color: "var(--muted-text)" }}>
            Selected: <strong style={{ color: "var(--primary-text)" }}>{activeThemeName}</strong>
          </span>
        </div>

        <div
          role="radiogroup"
          aria-label="Color theme presets"
          className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5"
        >
          {THEME_PRESETS.map((preset) => {
            const selected = draft.themeId === preset.id;
            const previewVars = buildThemeCssVars({ themeId: preset.id, mode: draft.mode });
            const cardContrast = getAccessibleContrastText(preset.accent);

            return (
              <button
                key={preset.id}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => selectPreset(preset)}
                data-theme-preview="card"
                style={{
                  borderColor: selected ? preset.accent : "var(--border-color)",
                  backgroundColor: "var(--secondary-background)",
                  boxShadow: selected ? `0 0 0 1px ${preset.accent}, 0 8px 20px ${previewVars["--shadow-color"]}` : "none",
                }}
                className="group relative flex flex-col rounded-[12px] border p-2.5 text-left transition-all duration-200 hover:-translate-y-0.5"
              >
                {/* Mini isolated UI sample */}
                <div
                  className="mb-2.5 flex h-16 overflow-hidden rounded-[8px] border"
                  style={{
                    backgroundColor: previewVars["--app-background"],
                    borderColor: previewVars["--border-color"],
                  }}
                >
                  {/* Mini Sidebar */}
                  <div
                    className="flex w-7 shrink-0 flex-col gap-1 border-r p-1.5"
                    style={{
                      backgroundColor: previewVars["--sidebar-background"],
                      borderColor: previewVars["--border-color"],
                    }}
                  >
                    <span
                      className="h-2.5 w-full rounded-[3px]"
                      style={{ backgroundColor: preset.accent }}
                    />
                    <span
                      className="h-1.5 w-full rounded-[2px] opacity-40"
                      style={{ backgroundColor: previewVars["--muted-text"] }}
                    />
                    <span
                      className="h-1.5 w-3/4 rounded-[2px] opacity-30"
                      style={{ backgroundColor: previewVars["--muted-text"] }}
                    />
                  </div>
                  {/* Mini Content */}
                  <div className="flex flex-1 flex-col justify-between p-1.5">
                    <div
                      className="h-4 w-full rounded-[4px] border"
                      style={{
                        backgroundColor: previewVars["--card-background"],
                        borderColor: previewVars["--border-color"],
                      }}
                    />
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className="h-2 w-8 rounded-full opacity-40"
                        style={{ backgroundColor: previewVars["--secondary-text"] }}
                      />
                      <span
                        className="h-3.5 w-8 rounded-[4px]"
                        style={{ backgroundColor: preset.accent }}
                      />
                    </div>
                  </div>
                </div>

                {/* Theme name + swatch */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="h-3.5 w-3.5 shrink-0 rounded-full border border-black/15"
                      style={{ backgroundColor: preset.accent }}
                    />
                    <span
                      className="truncate text-xs font-bold"
                      style={{ color: "var(--primary-text)" }}
                    >
                      {preset.name}
                    </span>
                  </div>
                  {selected && (
                    <span
                      className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full"
                      style={{ backgroundColor: preset.accent, color: cardContrast }}
                    >
                      <Check size={10} strokeWidth={3} />
                    </span>
                  )}
                </div>
                <span className="mt-0.5 truncate text-[10px]" style={{ color: "var(--muted-text)" }}>
                  {preset.style}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. Custom Accent Color */}
      <div
        className="mb-7 rounded-[12px] border p-4"
        style={{
          backgroundColor: "var(--secondary-background)",
          borderColor: "var(--border-color)",
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <h3
              className="text-xs font-bold uppercase tracking-wider"
              style={{ color: "var(--primary-text)" }}
            >
              Custom Accent Color
            </h3>
            <p className="text-[11px] mt-0.5" style={{ color: "var(--muted-text)" }}>
              Pick any color via picker, HEX code, or quick swatches. Foreground contrast auto-adjusts for readability.
            </p>
          </div>
          <span
            className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-mono text-[10px] font-bold"
            style={{
              backgroundColor: draftAccent,
              color: contrastText,
            }}
          >
            Aa · {contrastRatio}:1 ({contrastText === "#080808" ? "Dark text" : "Light text"})
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Native Color Picker */}
          <label
            htmlFor="custom-accent-picker"
            className="inline-flex cursor-pointer items-center gap-2 rounded-[10px] border px-3 py-2 text-xs font-semibold"
            style={{
              backgroundColor: "var(--card-background)",
              borderColor: "var(--border-color)",
              color: "var(--primary-text)",
            }}
          >
            <input
              id="custom-accent-picker"
              type="color"
              value={isValidHex(hexInput) ? normalizeHex(hexInput) : draftAccent}
              onChange={(e) => applyCustomHex(e.target.value)}
              className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent p-0"
              aria-label="Choose custom accent color"
            />
            <span>Color picker</span>
          </label>

          {/* HEX Input */}
          <div className="flex flex-col">
            <div className="flex items-center gap-2">
              <label htmlFor="custom-accent-hex" className="sr-only">
                Custom HEX color
              </label>
              <input
                id="custom-accent-hex"
                type="text"
                value={hexInput}
                onChange={(e) => applyCustomHex(e.target.value)}
                placeholder="#F5D66E"
                maxLength={7}
                aria-invalid={Boolean(hexError)}
                className="w-28 rounded-[10px] border px-3 py-2 font-mono text-xs font-bold uppercase outline-none transition"
                style={{
                  backgroundColor: "var(--card-background)",
                  borderColor: hexError ? "#f43f5e" : "var(--border-color)",
                  color: "var(--primary-text)",
                }}
              />
            </div>
            {hexError && (
              <span className="mt-1 text-[11px] font-medium text-rose-400" role="alert">
                {hexError}
              </span>
            )}
          </div>

          {/* Preset Quick Swatches */}
          <div className="flex flex-wrap items-center gap-1.5" aria-label="Preset accent swatches">
            {CUSTOM_ACCENT_PALETTE.map((swatch) => {
              const isSelected = draftAccent.toUpperCase() === swatch.toUpperCase();
              return (
                <button
                  key={swatch}
                  type="button"
                  onClick={() => applyCustomHex(swatch)}
                  aria-label={`Use accent ${swatch}`}
                  title={swatch}
                  className="flex h-6 w-6 items-center justify-center rounded-full border transition hover:scale-110"
                  style={{
                    backgroundColor: swatch,
                    borderColor: isSelected ? "var(--primary-text)" : "rgba(0,0,0,0.2)",
                    boxShadow: isSelected ? `0 0 0 2px var(--card-background), 0 0 0 3.5px ${swatch}` : "none",
                    color: getAccessibleContrastText(swatch),
                  }}
                >
                  {isSelected && <Check size={11} strokeWidth={3} />}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* 4. Live Interactive Theme Preview */}
      <div className="mb-6">
        <div className="flex items-center justify-between mb-3">
          <h3
            className="text-xs font-bold uppercase tracking-wider"
            style={{ color: "var(--secondary-text)" }}
          >
            Live Preview
          </h3>
          <span className="text-[11px]" style={{ color: "var(--muted-text)" }}>
            {activeThemeName} · {draftResolvedMode === "light" ? "Light" : "Dark"} surface
          </span>
        </div>

        <div
          data-theme-preview="live"
          className="flex overflow-hidden rounded-[14px] border transition-colors duration-200"
          style={{
            backgroundColor: draftVars["--app-background"],
            borderColor: draftVars["--border-color"],
            color: draftVars["--primary-text"],
            boxShadow: `0 10px 30px ${draftVars["--shadow-color"]}`,
          }}
        >
          {/* Preview Sidebar */}
          <div
            className="hidden sm:flex w-44 shrink-0 flex-col border-r p-3"
            style={{
              backgroundColor: draftVars["--sidebar-background"],
              borderColor: draftVars["--border-color"],
            }}
          >
            <div className="mb-3 flex items-center gap-2 px-2">
              <span
                className="flex h-6 w-6 items-center justify-center rounded-[7px] text-xs font-black"
                style={{
                  backgroundColor: draftVars["--accent-color"],
                  color: draftVars["--accent-contrast"],
                }}
              >
                V
              </span>
              <span
                className="text-sm font-extrabold tracking-tight"
                style={{ color: draftVars["--primary-text"] }}
              >
                VertexRecord
              </span>
            </div>
            <div className="flex flex-col gap-1">
              {PREVIEW_NAV.map((item) => {
                const Icon = item.icon;
                const active = previewNav === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setPreviewNav(item.id)}
                    className="flex items-center gap-2 rounded-[8px] px-2.5 py-2 text-xs font-medium transition-colors"
                    style={{
                      backgroundColor: active ? draftVars["--accent-muted"] : "transparent",
                      color: active ? draftVars["--accent-text"] : draftVars["--secondary-text"],
                      borderLeft: active
                        ? `2px solid ${draftVars["--accent-color"]}`
                        : "2px solid transparent",
                    }}
                  >
                    <Icon size={13} />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Preview Workspace */}
          <div className="flex-1 p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p
                  className="text-[10px] font-bold uppercase tracking-wider"
                  style={{ color: draftVars["--muted-text"] }}
                >
                  {PREVIEW_NAV.find((n) => n.id === previewNav)?.label} Preview
                </p>
                <h4
                  className="text-base font-extrabold"
                  style={{ color: draftVars["--primary-text"] }}
                >
                  Welcome back to VertexRecord
                </h4>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="rounded-[8px] border px-3 py-1.5 text-xs font-semibold transition"
                  style={{
                    backgroundColor: draftVars["--secondary-background"],
                    borderColor: draftVars["--border-color"],
                    color: draftVars["--secondary-text"],
                  }}
                >
                  Secondary
                </button>
                <button
                  type="button"
                  className="inline-flex items-center gap-1.5 rounded-[8px] px-3 py-1.5 text-xs font-bold transition"
                  style={{
                    backgroundColor: draftVars["--accent-color"],
                    color: draftVars["--accent-contrast"],
                  }}
                >
                  <Film size={12} /> Start Recording
                </button>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div
                className="rounded-[10px] border p-3.5"
                style={{
                  backgroundColor: draftVars["--card-background"],
                  borderColor: draftVars["--border-color"],
                }}
              >
                <div className="flex items-center justify-between mb-1.5">
                  <span
                    className="text-xs font-bold"
                    style={{ color: draftVars["--primary-text"] }}
                  >
                    Sample Recording Card
                  </span>
                  <span
                    className="rounded-full px-2 py-0.5 text-[10px] font-bold"
                    style={{
                      backgroundColor: draftVars["--accent-muted"],
                      color: draftVars["--accent-text"],
                    }}
                  >
                    1080p
                  </span>
                </div>
                <p className="text-[11px]" style={{ color: draftVars["--muted-text"] }}>
                  Hover states, borders, and active badges automatically adapt to {activeThemeName}.
                </p>
              </div>

              <div
                className="rounded-[10px] border p-3.5"
                style={{
                  backgroundColor: draftVars["--card-background"],
                  borderColor: draftVars["--accent-border"],
                }}
              >
                <label
                  htmlFor="theme-preview-input"
                  className="block text-[10px] font-bold uppercase tracking-wider mb-1.5"
                  style={{ color: draftVars["--secondary-text"] }}
                >
                  Active Input State
                </label>
                <input
                  id="theme-preview-input"
                  type="text"
                  readOnly
                  value={`${activeThemeName} · ${draftAccent}`}
                  className="w-full rounded-[8px] border px-2.5 py-1.5 font-mono text-xs outline-none"
                  style={{
                    backgroundColor: draftVars["--secondary-background"],
                    borderColor: draftVars["--accent-color"],
                    color: draftVars["--primary-text"],
                  }}
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 5. Action Buttons */}
      <div
        className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t"
        style={{ borderColor: "var(--border-color)" }}
      >
        <div className="space-y-1">
          <p className="text-[11px] font-medium" style={{ color: contrastAudit.valid ? "var(--success-color)" : "var(--warning-color)" }}>
            {contrastAudit.valid
              ? `WCAG AA verified · lowest contrast ${contrastAudit.minRatio}:1 (all 10 checks ≥ 4.5:1)`
              : `Contrast warning: ${contrastAudit.warnings[0]}`}
          </p>
          <p className="text-[11px]" style={{ color: "var(--muted-text)" }}>
            Saved per user account via Supabase profile metadata with localStorage anti-flash fallback.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            variant="ghost"
            onClick={handleReset}
            disabled={savingTheme || (isDefault && !hasChanges)}
            className="!py-2.5"
          >
            <RotateCcw size={15} /> Reset Theme
          </Button>
          <Button
            variant="primary"
            onClick={handleApply}
            loading={savingTheme}
            disabled={Boolean(hexError) || !hasChanges}
            className="!py-2.5"
          >
            <Check size={15} /> Apply Theme
          </Button>
        </div>
      </div>
    </section>
  );
}
