import { createContext, useCallback, useEffect, useMemo, useState } from "react";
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
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
}

function applyLocale(locale) {
  document.documentElement.lang = locale === "en" ? "en" : "th";
}

export function PrefsProvider({ children }) {
  const [theme, setThemeState] = useState(readTheme);
  const [locale, setLocaleState] = useState(readLocale);

  useEffect(() => {
    applyTheme(theme);
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      /* ignore */
    }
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
