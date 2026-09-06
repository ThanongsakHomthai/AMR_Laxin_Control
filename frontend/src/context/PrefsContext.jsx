import { createContext, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LOCALE_KEY, THEME_KEY } from "@/constants/config.js";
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

function applyTheme(theme) {
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
  root.style.removeProperty("background");
}

function applyLocale(locale) {
  document.documentElement.lang = locale === "en" ? "en" : "th";
}

export function PrefsProvider({ children }) {
  const [theme, setThemeState] = useState(readTheme);
  const [locale, setLocaleState] = useState(readLocale);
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

  const t = useCallback((key, vars) => translate(key, vars, locale), [locale]);

  const value = useMemo(
    () => ({
      theme,
      locale,
      setTheme: (next) => setThemeState(next === "light" ? "light" : "dark"),
      setLocale: (next) => setLocaleState(next === "en" ? "en" : "th"),
      t,
    }),
    [theme, locale, t]
  );

  return <PrefsContext.Provider value={value}>{children}</PrefsContext.Provider>;
}
