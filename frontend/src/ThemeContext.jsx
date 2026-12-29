import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useAuth } from "./AuthContext";
import { supabase } from "./supabase";
import {
  DEFAULT_THEME_PREF,
  THEME_USER_HINT_KEY,
  applyThemeToDocument,
  getActiveAccentHex,
  readStoredThemePref,
  resolveMode,
  sanitizeThemePref,
  writeStoredThemePref,
} from "./theme/themes";

const ThemeCtx = createContext(null);

export const useTheme = () => {
  const ctx = useContext(ThemeCtx);
  if (!ctx) {
    throw new Error("useTheme must be used inside ThemeProvider");
  }
  return ctx;
};

export function ThemeProvider({ children }) {
  const { user } = useAuth();
  const userId = user?.id || null;

  // Initialize synchronously from localStorage so there is zero flash on mount
  const [themePref, setThemePref] = useState(() => {
    const hintedUser =
      typeof localStorage !== "undefined" ? localStorage.getItem(THEME_USER_HINT_KEY) : null;
    return readStoredThemePref(hintedUser) || { ...DEFAULT_THEME_PREF };
  });

  const [systemMode, setSystemMode] = useState(() => resolveMode("system"));
  const [savingTheme, setSavingTheme] = useState(false);

  // Listen to OS color-scheme changes when mode is "system"
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-color-scheme: light)");
    const handleChange = () => {
      setSystemMode(mq.matches ? "light" : "dark");
    };
    handleChange();
    if (mq.addEventListener) {
      mq.addEventListener("change", handleChange);
      return () => mq.removeEventListener("change", handleChange);
    }
    mq.addListener(handleChange);
    return () => mq.removeListener(handleChange);
  }, []);

  // Load authenticated user's saved theme preference (Supabase first, then per-user localStorage)
  useEffect(() => {
    if (!userId) {
      const guestPref = readStoredThemePref(null) || { ...DEFAULT_THEME_PREF };
      setThemePref(guestPref);
      applyThemeToDocument(guestPref);
      return;
    }

    // Check localStorage scoped to this user first so logout -> login as another user switches immediately
    const remotePref = user?.theme_preferences ? sanitizeThemePref(user.theme_preferences) : null;
    const localUserPref = (() => {
      try {
        const raw = localStorage.getItem(`vr_theme_pref:${userId}`);
        return raw ? sanitizeThemePref(JSON.parse(raw)) : null;
      } catch {
        return null;
      }
    })();

    const chosen = remotePref || localUserPref || { ...DEFAULT_THEME_PREF };
    setThemePref(chosen);
    applyThemeToDocument(chosen);
    writeStoredThemePref(chosen, userId);
  }, [userId, user?.theme_preferences]);

  // Apply CSS variables whenever active preference or OS mode changes
  useEffect(() => {
    applyThemeToDocument(themePref);
  }, [themePref, systemMode]);

  const applyTheme = useCallback(
    async (nextPref) => {
      const safe = sanitizeThemePref(nextPref);
      setThemePref(safe);
      applyThemeToDocument(safe);
      writeStoredThemePref(safe, userId);

      // Persist per-user across devices via Supabase Auth user_metadata when available
      if (supabase && userId) {
        setSavingTheme(true);
        try {
          const { error } = await supabase.auth.updateUser({
            data: { theme_preferences: safe },
          });
          if (error) {
            return { ok: true, storage: "local", warning: error.message };
          }
          return { ok: true, storage: "supabase" };
        } catch (err) {
          return { ok: true, storage: "local", warning: err?.message || "Saved locally" };
        } finally {
          setSavingTheme(false);
        }
      }
      return { ok: true, storage: "local" };
    },
    [userId]
  );

  const resetTheme = useCallback(async () => {
    return applyTheme(DEFAULT_THEME_PREF);
  }, [applyTheme]);

  const resolvedMode = themePref.mode === "system" ? systemMode : themePref.mode;
  const accentHex = getActiveAccentHex(themePref);

  const value = useMemo(
    () => ({
      themePref,
      resolvedMode,
      systemMode,
      accentHex,
      savingTheme,
      applyTheme,
      resetTheme,
    }),
    [themePref, resolvedMode, systemMode, accentHex, savingTheme, applyTheme, resetTheme]
  );

  return <ThemeCtx.Provider value={value}>{children}</ThemeCtx.Provider>;
}
