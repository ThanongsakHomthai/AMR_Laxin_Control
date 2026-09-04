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
  const { setSiteTitle } = useSite();
  const { t } = usePrefs();
  const [items, setItems] = useState([]);
  const [locked, setLocked] = useState([]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    getSettings()
      .then((data) => {
        setItems(Array.isArray(data?.items) ? data.items : []);
        setLocked(Array.isArray(data?.locked) ? data.locked : []);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  const groups = useMemo(() => groupItems(items), [items]);

  function setValue(key, value) {
    setSaved(false);
    setItems((current) => current.map((item) => (item.key === key ? { ...item, value } : item)));
  }

  async function onSubmit(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const next = await saveSettings(items.map((item) => ({ key: item.key, value: item.value })));
      const savedItems = Array.isArray(next?.items) ? next.items : items;
      setItems(savedItems);
      setLocked(Array.isArray(next?.locked) ? next.locked : locked);
      setSiteTitle(settingValue({ items: savedItems }, "site_title", "aitech"));
      setSaved(true);
      setTimeout(() => setSaved(false), 1800);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="page-view settings-page">
      <div className="view-toolbar">
        <div>
          <h1>{t("nav.settings")}</h1>
          <p>{t("settings.lead")}</p>
        </div>
      </div>
      {loading ? (
        <p className="section-help" style={{ margin: "16px 20px" }}>
          {t("common.loading")}
        </p>
      ) : (
        <form className="settings-form" onSubmit={onSubmit}>
          {error ? <p className="login-error show">{error}</p> : null}
          {saved ? <p className="section-help">{t("common.saved")}</p> : null}

          <section className="settings-group">
            <h2 className="section-title">{t("settings.envTitle")}</h2>
            <p className="section-help">{t("settings.envHelp")}</p>
            <div className="form-grid">
              {locked.map((item) => (
                <div className="field" key={item.key}>
                  <label>{item.label}</label>
                  <input value={item.value} disabled readOnly />
                  {item.hint ? <span className="field-hint">{item.hint}</span> : null}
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
                    {item.hint ? <span className="field-hint">{item.hint}</span> : null}
                  </div>
                ))}
              </div>
            </section>
          ))}

          <div className="form-actions">
            <button className="btn btn-primary" type="submit" disabled={busy}>
              {busy ? t("common.saving") : t("settings.save")}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
