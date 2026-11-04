import { useEffect, useState } from "react";
import csvIcon from "@/assets/icons/csv.png";
import { FilterSelect } from "@/components/FilterSelect.jsx";
import { API_PATHS } from "@/constants/api.js";
import { downloadLogsCsv, getBatteryLogs, getOrderLogs } from "@/services/logsService.js";
import { usePrefs } from "@/hooks/usePrefs.js";

const PAGE_SIZE = 50;

function pad2(value) {
  return String(value).padStart(2, "0");
}

function formatStamp(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return `${pad2(date.getDate())}/${pad2(date.getMonth() + 1)}/${pad2(date.getFullYear() % 100)} ${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}

export function Logs() {
  const { t, locale } = usePrefs();
  const [tab, setTab] = useState("order");
  const [windowName, setWindowName] = useState("");
  const [windows, setWindows] = useState([]);
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");

  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError("");
    const offset = (page - 1) * PAGE_SIZE;
    const request =
      tab === "battery"
        ? getBatteryLogs({ limit: PAGE_SIZE, offset })
        : getOrderLogs({ window: windowName, limit: PAGE_SIZE, offset });

    request
      .then((data) => {
        if (!alive) return;
        if (tab === "order") {
          const nextWindows = Array.isArray(data?.windows) ? data.windows : [];
          setWindows(nextWindows);
          const nextWindow = String(data?.window || nextWindows[0]?.name || "");
          if (!windowName && nextWindow) setWindowName(nextWindow);
        }
        setItems(Array.isArray(data?.items) ? data.items : []);
        setTotal(Number(data?.total) || 0);
      })
      .catch((err) => {
        if (!alive) return;
        setItems([]);
        setTotal(0);
        setError(err.message);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [tab, windowName, page]);

  function selectTab(next) {
    setTab(next);
    setPage(1);
    setItems([]);
    setError("");
  }

  function selectWindow(name) {
    if (name === windowName) return;
    setWindowName(name);
    setPage(1);
  }

  async function exportCsv() {
    if (exporting || total === 0) return;
    if (tab === "order" && !windowName) return;
    setExporting(true);
    setError("");
    try {
      const lang = locale === "en" ? "en" : "th";
      if (tab === "battery") {
        const query = new URLSearchParams({ lang });
        await downloadLogsCsv(`${API_PATHS.logsBatteryCsv}?${query}`, "monitor-battery.csv");
      } else {
        const query = new URLSearchParams({ window: windowName, lang });
        await downloadLogsCsv(`${API_PATHS.logsOrdersCsv}?${query}`, "monitor-order.csv");
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setExporting(false);
    }
  }

  return (
    <section className="page-view logs-page">
      <div className="view-toolbar">
        <div>
          <h1>{t("nav.logs")}</h1>
          <p className="ui-hint">{t("logs.lead")}</p>
        </div>
      </div>

      <div className="logs-body">
        <div className="logs-tabs" role="tablist">
          <button
            type="button"
            className={"logs-tab" + (tab === "order" ? " is-on" : "")}
            onClick={() => selectTab("order")}
          >
            {t("logs.order")}
          </button>
          <button
            type="button"
            className={"logs-tab" + (tab === "battery" ? " is-on" : "")}
            onClick={() => selectTab("battery")}
          >
            {t("logs.battery")}
          </button>
        </div>

        <div className="logs-tools">
          {tab === "order" ? (
            <div className="logs-windows">
              {windows.length ? (
                <FilterSelect
                  value={windowName}
                  placeholder={t("logs.windowPh")}
                  menuClassName="logs-window-menu"
                  options={[...windows]
                    .map((item) => {
                      const key = item.name || t("logs.noWindow");
                      const shown = String(item.windowName || "").trim();
                      const title = shown && shown !== item.name ? `${key} · ${shown}` : key;
                      return { value: item.name, label: `${title} · ${item.count}` };
                    })
                    .sort((a, b) => a.label.localeCompare(b.label, locale, { numeric: true, sensitivity: "base" }))}
                  onChange={selectWindow}
                />
              ) : (
                <p className="section-help">{loading ? t("common.loading") : t("logs.emptyWindows")}</p>
              )}
            </div>
          ) : (
            <span />
          )}
          <button
            className="btn btn-ghost toolbar-icon-btn logs-export"
            type="button"
            disabled={exporting || loading || total === 0 || (tab === "order" && !windowName)}
            onClick={exportCsv}
          >
            <img className="logs-csv-icon" src={csvIcon} alt="" />
            {exporting ? t("logs.exporting") : t("logs.export")}
          </button>
        </div>

        {error ? <p className="login-error show">{error}</p> : null}

        <div className="logs-table-wrap">
          {loading ? (
            <p className="section-help">{t("common.loading")}</p>
          ) : items.length === 0 ? (
            <p className="section-help">{t("logs.empty")}</p>
          ) : tab === "order" ? (
            <table className="logs-table">
              <thead>
                <tr>
                  <th>{t("logs.col.created")}</th>
                  <th>{t("logs.col.window")}</th>
                  <th>{t("logs.col.windowName")}</th>
                  <th>{t("field.amr")}</th>
                  <th>{t("logs.col.kind")}</th>
                  <th>{t("logs.col.source")}</th>
                  <th>{t("logs.col.message")}</th>
                </tr>
              </thead>
              <tbody>
                {items.map((row) => (
                  <tr key={row.id}>
                    <td>{formatStamp(row.createdAt)}</td>
                    <td>{row.windowKey || "—"}</td>
                    <td>{row.windowName || "—"}</td>
                    <td>{row.amrId || "—"}</td>
                    <td>{row.kind || "—"}</td>
                    <td>{row.source || "—"}</td>
                    <td className="logs-message">{row.message || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <table className="logs-table">
              <thead>
                <tr>
                  <th>{t("logs.col.time")}</th>
                  <th>{t("field.amr")}</th>
                  <th>{t("logs.col.vehicle")}</th>
                  <th>{t("logs.col.battery")}</th>
                </tr>
              </thead>
              <tbody>
                {items.map((row) => (
                  <tr key={row.id}>
                    <td>{formatStamp(row.loggedAt)}</td>
                    <td>{row.amrId || "—"}</td>
                    <td>{row.amrName || "—"}</td>
                    <td>{Number.isFinite(row.battery) ? `${row.battery.toFixed(1)}%` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="logs-pager">
          <button type="button" disabled={page <= 1} onClick={() => setPage((n) => Math.max(1, n - 1))}>
            {t("logs.prev")}
          </button>
          <span>
            {t("logs.page", { page, pages, total })}
          </span>
          <button type="button" disabled={page >= pages} onClick={() => setPage((n) => Math.min(pages, n + 1))}>
            {t("logs.next")}
          </button>
        </div>
      </div>
    </section>
  );
}
