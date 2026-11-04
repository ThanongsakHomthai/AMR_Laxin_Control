import { usePrefs } from "@/hooks/usePrefs.js";

export function PrefsSwitch({ floating = false }) {
  const { theme, locale, showHints, setTheme, setLocale, setShowHints, t } = usePrefs();

  return (
    <div className={"prefs-dock" + (floating ? " is-floating" : "")}>
      <div className="prefs-switch" role="group" aria-label={t("prefs.theme")}>
        <button
          type="button"
          className={theme === "light" ? "is-on" : ""}
          aria-pressed={theme === "light"}
          title={t("prefs.light")}
          onClick={() => setTheme("light")}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
            <circle cx="12" cy="12" r="4" />
            <path d="M12 3v2M12 19v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M3 12h2M19 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
          </svg>
        </button>
        <button
          type="button"
          className={theme === "dark" ? "is-on" : ""}
          aria-pressed={theme === "dark"}
          title={t("prefs.dark")}
          onClick={() => setTheme("dark")}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
            <path d="M15.5 4.5A8 8 0 1 0 19.5 15 6.4 6.4 0 0 1 15.5 4.5z" />
          </svg>
        </button>
      </div>
      <div className="prefs-switch is-slide" role="group" aria-label={t("prefs.lang")}>
        <span className={"prefs-switch-thumb" + (locale === "en" ? " is-end" : "")} aria-hidden="true" />
        <button type="button" className={locale === "th" ? "is-on" : ""} aria-pressed={locale === "th"} title={t("prefs.th")} onClick={() => setLocale("th")}>
          TH
        </button>
        <button type="button" className={locale === "en" ? "is-on" : ""} aria-pressed={locale === "en"} title={t("prefs.en")} onClick={() => setLocale("en")}>
          EN
        </button>
      </div>
      <div className="prefs-switch is-slide" role="group" aria-label={t("prefs.hints")}>
        <span className={"prefs-switch-thumb" + (!showHints ? " is-end" : "")} aria-hidden="true" />
        <button
          type="button"
          className={showHints ? "is-on" : ""}
          aria-pressed={showHints}
          title={t("prefs.hints")}
          onClick={() => setShowHints(true)}
        >
          {t("prefs.hintsOn")}
        </button>
        <button
          type="button"
          className={!showHints ? "is-on" : ""}
          aria-pressed={!showHints}
          title={t("prefs.hints")}
          onClick={() => setShowHints(false)}
        >
          {t("prefs.hintsOff")}
        </button>
      </div>
    </div>
  );
}
