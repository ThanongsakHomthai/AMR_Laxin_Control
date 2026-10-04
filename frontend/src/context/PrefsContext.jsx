import { createContext, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { HINTS_KEY, LOCALE_KEY, THEME_KEY } from "@/constants/config.js";
import { translate } from "@/i18n/messages.js";

export const PrefsContext = createContext(null);

function readTheme() {
  try {
    return localStorage.getItem(THEME_KEY) === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

function readLocale() {
  try {
    return localStorage.getItem(LOCALE_KEY) === "en" ? "en" : "th";
  } catch {
    return "th";
  }
}

function readShowHints() {
  try {
    return localStorage.getItem(HINTS_KEY) === "1";
  } catch {
    return false;
  }
}

function applyTheme(theme) {
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
  root.style.removeProperty("background");
}

function applyLocale(locale) {
  document.documentElement.lang = locale === "en" ? "en" : "th";
}

function applyShowHints(showHints) {
  document.documentElement.dataset.showHints = showHints ? "1" : "0";
}

export function PrefsProvider({ children }) {
  const [theme, setThemeState] = useState(readTheme);
  const [locale, setLocaleState] = useState(readLocale);
  const [showHints, setShowHintsState] = useState(() => {
    const next = readShowHints();
    applyShowHints(next);
    return next;
  });
  const prevTheme = useRef(theme);

  useEffect(() => {
    applyTheme(theme);
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      /* ignore */
    }

    const changed = prevTheme.current !== theme;
    prevTheme.current = theme;
    if (!changed) return;

    const root = document.documentElement;
    root.classList.add("theme-switching");
    const timer = window.setTimeout(() => {
      root.classList.remove("theme-switching");
    }, 420);

    return () => {
      window.clearTimeout(timer);
      root.classList.remove("theme-switching");
    };
  }, [theme]);

  useEffect(() => {
    applyLocale(locale);
    try {
      localStorage.setItem(LOCALE_KEY, locale);
    } catch {
      /* ignore */
    }
  }, [locale]);

  useEffect(() => {
    applyShowHints(showHints);
    try {
      localStorage.setItem(HINTS_KEY, showHints ? "1" : "0");
    } catch {
      /* ignore */
    }
  }, [showHints]);

  const t = useCallback((key, vars) => translate(key, vars, locale), [locale]);

  const value = useMemo(
    () => ({
      theme,
      locale,
      showHints,
      setTheme: (next) => setThemeState(next === "light" ? "light" : "dark"),
      setLocale: (next) => setLocaleState(next === "en" ? "en" : "th"),
      setShowHints: (next) => setShowHintsState(Boolean(next)),
      t,
    }),
    [theme, locale, showHints, t]
  );

  return <PrefsContext.Provider value={value}>{children}</PrefsContext.Provider>;
}
