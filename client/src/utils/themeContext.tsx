import React, { createContext, useContext, useEffect, useState, useCallback } from "react";
import { STORAGE_BASE_SETTINGS, userStorage } from "./userStorage";

export type Theme = "light" | "dark" | "system";

export const STORAGE_KEY_THEME = "HomeBudget_Theme";
export const PREFERENCES_HYDRATED_EVENT = "budgetflows:preferences-hydrated";

interface ThemeContextType {
  theme: Theme;
  resolvedTheme: "light" | "dark";
  isDark: boolean;
  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
}

const THEME_CONTEXT_SYMBOL = Symbol.for("budgetflows.ThemeContext");
const themeContextStore = globalThis as Record<
  symbol,
  React.Context<ThemeContextType | undefined> | undefined
>;

const ThemeContext =
  themeContextStore[THEME_CONTEXT_SYMBOL] ??
  (themeContextStore[THEME_CONTEXT_SYMBOL] = createContext<
    ThemeContextType | undefined
  >(undefined));

function getSystemTheme(): "light" | "dark" {
  if (typeof window === "undefined") return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

function syncThemeToAccountSettings(nextTheme: Theme): void {
  const uid = userStorage.getActiveUid();
  if (!uid || uid === "guest") return;
  try {
    const current = userStorage.getJSON<Record<string, unknown>>(
      STORAGE_BASE_SETTINGS,
      {},
      uid
    );
    if (current?.theme === nextTheme) return;
    userStorage.setJSON(
      STORAGE_BASE_SETTINGS,
      { ...current, theme: nextTheme },
      uid
    );
    userStorage.markLocalModified(uid);
  } catch {
    // ignore storage errors
  }
}

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [theme, setThemeState] = useState<Theme>(() => {
    if (typeof window === "undefined") return "system";
    try {
      const stored = localStorage.getItem(STORAGE_KEY_THEME);
      if (stored === "light" || stored === "dark" || stored === "system") {
        return stored;
      }
    } catch {
      // ignore
    }
    return "system"; // Default: respect operating system preference on first launch
  });

  const [resolvedTheme, setResolvedTheme] = useState<"light" | "dark">(() => {
    if (theme === "system") return getSystemTheme();
    return theme;
  });

  // Apply theme to DOM and localStorage
  const applyTheme = useCallback((targetTheme: Theme) => {
    const root = document.documentElement;
    const resolved = targetTheme === "system" ? getSystemTheme() : targetTheme;

    setResolvedTheme(resolved);

    if (resolved === "dark") {
      root.classList.add("dark");
      root.style.colorScheme = "dark";
    } else {
      root.classList.remove("dark");
      root.style.colorScheme = "light";
    }

    try {
      localStorage.setItem(STORAGE_KEY_THEME, targetTheme);
    } catch {
      // ignore
    }
  }, []);

  const setTheme = useCallback(
    (newTheme: Theme) => {
      setThemeState(newTheme);
      applyTheme(newTheme);
      syncThemeToAccountSettings(newTheme);
    },
    [applyTheme]
  );

  const toggleTheme = useCallback(() => {
    setThemeState((prev: Theme) => {
      const currentResolved = prev === "system" ? getSystemTheme() : prev;
      const nextTheme: Theme = currentResolved === "dark" ? "light" : "dark";
      applyTheme(nextTheme);
      syncThemeToAccountSettings(nextTheme);
      return nextTheme;
    });
  }, [applyTheme]);

  // Listen for cloud preference hydration without marking local dirty
  useEffect(() => {
    const handleHydrated = (ev: Event) => {
      const nextTheme = (ev as CustomEvent<{ theme?: Theme }>)?.detail?.theme;
      if (nextTheme === "light" || nextTheme === "dark" || nextTheme === "system") {
        setThemeState(nextTheme);
        applyTheme(nextTheme);
      }
    };
    window.addEventListener(PREFERENCES_HYDRATED_EVENT, handleHydrated);
    return () => window.removeEventListener(PREFERENCES_HYDRATED_EVENT, handleHydrated);
  }, [applyTheme]);

  // Handle system preference changes when on "system" mode
  useEffect(() => {
    applyTheme(theme);

    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    const handleChange = () => {
      if (theme === "system") {
        applyTheme("system");
      }
    };

    mediaQuery.addEventListener("change", handleChange);
    return () => mediaQuery.removeEventListener("change", handleChange);
  }, [theme, applyTheme]);

  const isDark = resolvedTheme === "dark";

  return (
    <ThemeContext.Provider
      value={{
        theme,
        resolvedTheme,
        isDark,
        setTheme,
        toggleTheme,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
};

export function useTheme(): ThemeContextType {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error("useTheme must be used within a ThemeProvider");
  }
  return context;
}
