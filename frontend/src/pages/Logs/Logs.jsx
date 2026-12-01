import { useEffect, useMemo, useState } from "react";
import csvIcon from "@/assets/icons/csv.png";
import { FilterSelect } from "@/components/FilterSelect.jsx";
import { API_PATHS } from "@/constants/api.js";
import {
  downloadLogsFile,
  getBatteryLogContent,
  getLogContent,
  listBatteryLogs,
  listLogFiles,
} from "@/services/logsService.js";
import { usePrefs } from "@/hooks/usePrefs.js";

function formatBytes(value) {
  const size = Number(value) || 0;
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

export function Logs() {
  const { t } = usePrefs();
  const [source, setSource] = useState("file");
  const [files, setFiles] = useState([]);
  const [amrs, setAmrs] = useState([]);
  const [name, setName] = useState("");
  const [amrId, setAmrId] = useState("");
  const [date, setDate] = useState("");
  const [loading, setLoading] = useState(true);
  const [contentLoading, setContentLoading] = useState(false);
  const [content, setContent] = useState("");
  const [contentMeta, setContentMeta] = useState(null);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");

  const isFile = source === "file";
  const selectedFile = useMemo(() => files.find((item) => item.name === name) || null, [files, name]);
  const selectedAmr = useMemo(() => amrs.find((item) => item.amrId === amrId) || null, [amrs, amrId]);
  const dates = isFile ? selectedFile?.dates || [] : selectedAmr?.dates || [];
  const selectedDate = dates.find((item) => item.date === date) || null;
  const canExport = isFile ? Boolean(name && date) : Boolean(amrId && date);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError("");
    setContent("");
    setContentMeta(null);

    const request = isFile ? listLogFiles() : listBatteryLogs();
    request
      .then((data) => {
        if (!alive) return;
        if (isFile) {
          const nextFiles = Array.isArray(data?.files) ? data.files : [];
          setFiles(nextFiles);
          setAmrs([]);
          const first = nextFiles[0];
          setName(first?.name || "");
          setAmrId("");
          setDate(first?.dates?.[0]?.date || "");
        } else {
          const nextAmrs = Array.isArray(data?.amrs) ? data.amrs : [];
          setAmrs(nextAmrs);
          setFiles([]);
          const first = nextAmrs[0];
          setAmrId(first?.amrId || "");
          setName("");
          setDate(first?.dates?.[0]?.date || "");
        }
      })
      .catch((err) => {
        if (!alive) return;
        setFiles([]);
        setAmrs([]);
        setName("");
        setAmrId("");
        setDate("");
        setError(err.message);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [isFile]);

  useEffect(() => {
    const selected = isFile ? selectedFile : selectedAmr;
    if (!selected) {
      if (date) setDate("");
      return;
    }
    if (!dates.some((item) => item.date === date)) {
      setDate(dates[0]?.date || "");
    }
  }, [isFile, selectedFile, selectedAmr, dates, date]);

  useEffect(() => {
    if (isFile) {
      if (!name || !date) {
        setContent("");
        setContentMeta(null);
        setContentLoading(false);
        return;
      }
    } else if (!amrId || !date) {
      setContent("");
      setContentMeta(null);
      setContentLoading(false);
      return;
    }

    let alive = true;
    setContentLoading(true);
    setContent("");
    setContentMeta(null);
    setError("");

    const request = isFile
      ? getLogContent({ name, date })
      : getBatteryLogContent({ amrId, date });

    request
      .then((data) => {
        if (!alive) return;
        setContent(String(data?.content || ""));
        if (isFile) {
          setContentMeta({
            fileName: String(data?.fileName || `${name}_${date}.txt`),
            size: Number(data?.size) || 0,
            truncated: Boolean(data?.truncated),
            count: 0,
          });
        } else {
          setContentMeta({
            fileName: String(data?.fileName || `battery-${amrId}_${date}.csv`),
            size: 0,
            truncated: Boolean(data?.truncated),
            count: Number(data?.count) || 0,
            amrName: String(data?.amrName || "").trim(),
          });
        }
      })
      .catch((err) => {
        if (!alive) return;
        setContent("");
        setContentMeta(null);
        setError(err.message);
      })
      .finally(() => {
        if (alive) setContentLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [isFile, name, amrId, date]);

  function selectSource(next) {
    if (next === source) return;
    setSource(next);
  }

  function selectName(next) {
    if (next === name) return;
    setName(next);
    const group = files.find((item) => item.name === next);
    setDate(group?.dates?.[0]?.date || "");
  }

  function selectAmr(next) {
    if (next === amrId) return;
    setAmrId(next);
    const group = amrs.find((item) => item.amrId === next);
    setDate(group?.dates?.[0]?.date || "");
  }

  async function exportFile() {
    if (exporting || !canExport) return;
    setExporting(true);
    setError("");
    try {
      if (isFile) {
        const query = new URLSearchParams({ name, date });
        await downloadLogsFile(`${API_PATHS.logsExport}?${query}`, `${name}_${date}.txt`);
      } else {
        const query = new URLSearchParams({ amrId, date });
        await downloadLogsFile(
          `${API_PATHS.logsBatteryExport}?${query}`,
          `battery-${amrId}_${date}.csv`
        );
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setExporting(false);
    }
  }

  const emptyList = isFile ? t("logs.emptyFiles") : t("logs.emptyBattery");
  const emptyDates = isFile ? t("logs.emptyDates") : t("logs.emptyBatteryDates");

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
            className={"logs-tab" + (isFile ? " is-on" : "")}
            onClick={() => selectSource("file")}
          >
            {t("logs.tabFile")}
          </button>
          <button
            type="button"
            className={"logs-tab" + (!isFile ? " is-on" : "")}
            onClick={() => selectSource("battery")}
          >
            {t("logs.tabBattery")}
          </button>
        </div>

        <div className="logs-tools logs-tools-export">
          <div className="logs-pickers">
            <div className="logs-picker">
              <label className="logs-picker-label">
                {isFile ? t("logs.fileName") : t("logs.amrId")}
              </label>
              {(isFile ? files.length : amrs.length) ? (
                <FilterSelect
                  value={isFile ? name : amrId}
                  placeholder={isFile ? t("logs.fileNamePh") : t("logs.amrIdPh")}
                  menuClassName="logs-window-menu"
                  options={
                    isFile
                      ? files.map((item) => ({
                          value: item.name,
                          label: `${item.name} · ${item.dates?.length || 0}`,
                        }))
                      : amrs.map((item) => {
                          const title = item.amrName && item.amrName !== item.amrId
                            ? `${item.amrId} · ${item.amrName}`
                            : item.amrId;
                          return {
                            value: item.amrId,
                            label: `${title} · ${item.count || 0}`,
                          };
                        })
                  }
                  onChange={isFile ? selectName : selectAmr}
                />
              ) : (
                <p className="section-help">{loading ? t("common.loading") : emptyList}</p>
              )}
            </div>
            <div className="logs-picker">
              <label className="logs-picker-label">
                {isFile ? t("logs.fileDate") : t("logs.batteryDate")}
              </label>
              {dates.length ? (
                <FilterSelect
                  value={date}
                  placeholder={isFile ? t("logs.fileDatePh") : t("logs.batteryDatePh")}
                  menuClassName="logs-window-menu"
                  options={dates.map((item) => ({
                    value: item.date,
                    label: isFile
                      ? `${item.date} · ${formatBytes(item.size)}`
                      : `${item.date} · ${item.count || 0}`,
                  }))}
                  onChange={setDate}
                />
              ) : (
                <p className="section-help">{loading ? t("common.loading") : emptyDates}</p>
              )}
            </div>
          </div>
          <button
            className="btn btn-ghost toolbar-icon-btn logs-export"
            type="button"
            disabled={exporting || loading || !canExport}
            onClick={exportFile}
          >
            <img className="logs-csv-icon" src={csvIcon} alt="" />
            {exporting ? t("logs.exporting") : t("logs.export")}
          </button>
        </div>

        {error ? <p className="login-error show">{error}</p> : null}

        <div className="logs-export-card">
          {loading ? (
            <p className="section-help">{t("common.loading")}</p>
          ) : !(isFile ? files.length : amrs.length) ? (
            <p className="section-help">{emptyList}</p>
          ) : !selectedDate ? (
            <p className="section-help">{t("logs.pickFile")}</p>
          ) : (
            <>
              <div className="logs-export-head">
                <p className="logs-export-summary">
                  <strong>
                    {contentMeta?.fileName ||
                      (isFile
                        ? selectedDate.fileName
                        : `battery-${amrId}_${date}.csv`)}
                  </strong>
                </p>
                <p className="section-help">
                  {isFile
                    ? t("logs.exportHint", {
                        name,
                        date,
                        size: formatBytes(contentMeta?.size ?? selectedDate.size),
                      })
                    : t("logs.batteryHint", {
                        amrId,
                        name: contentMeta?.amrName || selectedAmr?.amrName || amrId,
                        date,
                        count: contentMeta?.count ?? selectedDate.count ?? 0,
                      })}
                  {contentMeta?.truncated ? ` · ${t("logs.truncated")}` : ""}
                </p>
              </div>
              {contentLoading ? (
                <p className="section-help">{t("common.loading")}</p>
              ) : content ? (
                <pre className="logs-export-view">{content}</pre>
              ) : (
                <p className="section-help">{t("logs.emptyContent")}</p>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
}
