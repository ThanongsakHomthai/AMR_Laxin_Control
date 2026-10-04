import { useEffect, useMemo, useState } from "react";
import { getSettings, saveSettings, settingValue } from "@/services/settingsService.js";
import { usePrefs } from "@/hooks/usePrefs.js";
import { useSite } from "@/hooks/useSite.js";

const GROUP_KEYS = {
  "RCS / AMR": "settings.group.rcs",
  Monitor: "settings.group.monitor",
  ระบบ: "settings.group.system",
  เว็บ: "settings.group.web",
  บัญชี: "settings.group.account",
  ทั่วไป: "settings.group.general",
};

function groupItems(items) {
  const groups = [];
  const index = new Map();
  for (const item of items || []) {
    const name = item.group_name || "ทั่วไป";
    if (!index.has(name)) {
      index.set(name, groups.length);
      groups.push({ name, items: [] });
    }
    groups[index.get(name)].items.push(item);
  }
  return groups;
}

export function Settings() {
  const { setSiteTitle, setMapId } = useSite();
  const { t, showHints, setShowHints } = usePrefs();
  const [items, setItems] = useState([]);
  const [locked, setLocked] = useState([]);
  const [chargerMin, setChargerMin] = useState("0");
  const [chargerMax, setChargerMax] = useState("100");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [askSave, setAskSave] = useState(false);
  const [updated, setUpdated] = useState(false);

  useEffect(() => {
    getSettings()
      .then((data) => {
        setItems(Array.isArray(data?.items) ? data.items : []);
        setLocked(Array.isArray(data?.locked) ? data.locked : []);
        setChargerMin(String(data?.other?.charger_min ?? 0));
        setChargerMax(String(data?.other?.charger_max ?? 100));
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  const groups = useMemo(() => groupItems(items), [items]);

  function setValue(key, value) {
    setItems((current) => current.map((item) => (item.key === key ? { ...item, value } : item)));
  }

  function onSubmit(event) {
    event.preventDefault();
    if (busy || askSave) return;
    setError("");
    setAskSave(true);
  }

  async function confirmSave() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const next = await saveSettings(
        items.map((item) => ({ key: item.key, value: item.value })),
        { other: { charger_min: chargerMin, charger_max: chargerMax } }
      );
      const savedItems = Array.isArray(next?.items) ? next.items : items;
      setItems(savedItems);
      setLocked(Array.isArray(next?.locked) ? next.locked : locked);
      setChargerMin(String(next?.other?.charger_min ?? chargerMin));
      setChargerMax(String(next?.other?.charger_max ?? chargerMax));
      setSiteTitle(settingValue({ items: savedItems }, "site_title", "aitech"));
      setMapId(settingValue({ items: savedItems }, "monitor_map_id", 32));
      setAskSave(false);
      setUpdated(true);
    } catch (err) {
      setError(err.message);
      setAskSave(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="page-view settings-page">
      <div className="view-toolbar">
        <div>
          <h1>{t("nav.settings")}</h1>
          <p className="ui-hint">{t("settings.lead")}</p>
        </div>
        <label className="field-check settings-hints-toggle">
          <input
            type="checkbox"
            checked={showHints}
            onChange={(event) => setShowHints(event.target.checked)}
          />
          {t("prefs.hints")}
        </label>
      </div>
      {loading ? (
        <p className="section-help" style={{ margin: "16px 20px" }}>
          {t("common.loading")}
        </p>
      ) : updated ? (
        <div className="settings-updated">
          <p>{t("settings.updated")}</p>
        </div>
      ) : (
        <form className="settings-form" onSubmit={onSubmit}>
          {error ? <p className="login-error show">{error}</p> : null}

          <section className="settings-group">
            <h2 className="section-title">{t("settings.envTitle")}</h2>
            <p className="section-help ui-hint">{t("settings.envHelp")}</p>
            <div className="form-grid">
              {locked.map((item) => (
                <div className="field" key={item.key}>
                  <label>{item.label}</label>
                  <input value={item.value} disabled readOnly />
                  {showHints && item.hint ? <span className="field-hint">{item.hint}</span> : null}
                </div>
              ))}
            </div>
          </section>

          {groups.map((group) => (
            <section className="settings-group" key={group.name}>
              <h2 className="section-title">{GROUP_KEYS[group.name] ? t(GROUP_KEYS[group.name]) : group.name}</h2>
              <div className="form-grid">
                {group.items.map((item) => (
                  <div className="field" key={item.key}>
                    <label htmlFor={`setting-${item.key}`}>{item.label}</label>
                    {item.value_type === "text" ? (
                      <textarea
                        id={`setting-${item.key}`}
                        rows={2}
                        value={item.value}
                        onChange={(event) => setValue(item.key, event.target.value)}
                      />
                    ) : (
                      <input
                        id={`setting-${item.key}`}
                        type={item.value_type === "password" ? "password" : item.value_type === "number" ? "number" : "text"}
                        maxLength={item.key === "site_title" ? 32 : undefined}
                        value={item.value}
                        onChange={(event) => setValue(item.key, event.target.value)}
                      />
                    )}
                    {showHints && item.hint ? <span className="field-hint">{item.hint}</span> : null}
                  </div>
                ))}
              </div>
            </section>
          ))}

          <section className="settings-group">
            <h2 className="section-title">{t("settings.group.charger")}</h2>
            <p className="section-help ui-hint">{t("settings.chargerHelp")}</p>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="setting-charger-min">{t("settings.chargerMin")}</label>
                <input
                  id="setting-charger-min"
                  type="number"
                  min="0"
                  max="100"
                  step="0.01"
                  value={chargerMin}
                  onChange={(event) => setChargerMin(event.target.value)}
                />
                {showHints ? <span className="field-hint">{t("settings.chargerMinHint")}</span> : null}
              </div>
              <div className="field">
                <label htmlFor="setting-charger-max">{t("settings.chargerMax")}</label>
                <input
                  id="setting-charger-max"
                  type="number"
                  min="0"
                  max="100"
                  step="0.01"
                  value={chargerMax}
                  onChange={(event) => setChargerMax(event.target.value)}
                />
                {showHints ? <span className="field-hint">{t("settings.chargerMaxHint")}</span> : null}
              </div>
            </div>
          </section>

          <div className="form-actions">
            <button className="btn btn-primary" type="submit" disabled={busy}>
              {busy ? t("common.saving") : t("settings.save")}
            </button>
          </div>
        </form>
      )}
      {askSave ? (
        <div
          className="confirm-overlay"
          onClick={() => {
            if (!busy) setAskSave(false);
          }}
        >
          <div className="confirm-dialog" onClick={(event) => event.stopPropagation()}>
            <h3>{t("settings.saveConfirmTitle")}</h3>
            <p>{t("settings.saveConfirmAsk")}</p>
            <div className="confirm-actions">
              <button className="btn btn-ghost" type="button" disabled={busy} onClick={() => setAskSave(false)}>
                {t("common.cancel")}
              </button>
              <button className="btn btn-primary" type="button" disabled={busy} onClick={confirmSave}>
                {busy ? t("common.saving") : t("settings.confirm")}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
