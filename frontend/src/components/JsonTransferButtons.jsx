import { useRef, useState } from "react";
import exportIcon from "@/assets/icons/download.svg";
import importIcon from "@/assets/icons/upload.svg";
import { ToolbarIcon } from "@/components/ToolbarIcon.jsx";
import { downloadJson, readJsonFile, stampFilename } from "@/utils/jsonTransfer.js";
import { usePrefs } from "@/hooks/usePrefs.js"; 

export function JsonTransferButtons({
  expectedKind,
  filenamePrefix,
  buildExport,
  onImport,
  onError,
  disabled = false,
  importDisabled = false,
}) {
  const { t } = usePrefs();
  const inputRef = useRef(null);
  const [pending, setPending] = useState(null);
  const [busy, setBusy] = useState(false);

  function exportNow() {
    if (disabled || busy) return;
    try {
      const payload = buildExport();
      downloadJson(stampFilename(filenamePrefix), payload);
    } catch (err) {
      onError?.(err.message || t("transfer.badFile"));
    }
  }

  async function onPick(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const data = await readJsonFile(file);
      if (!data || data.kind !== expectedKind) {
        onError?.(t("transfer.wrongMenu"));
        return;
      }
      setPending(data);
    } catch {
      onError?.(t("transfer.badFile"));
    }
  }

  async function confirmImport() {
    if (!pending || busy) return;
    setBusy(true);
    try {
      await onImport(pending);
      setPending(null);
    } catch (err) {
      onError?.(err.message || t("transfer.badFile"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        className="btn btn-ghost transfer-icon-btn"
        type="button"
        disabled={disabled || busy}
        onClick={exportNow}
      >
        <ToolbarIcon src={exportIcon} />
        {t("common.export")}
      </button>
      <button
        className="btn btn-ghost transfer-icon-btn"
        type="button"
        disabled={disabled || importDisabled || busy}
        onClick={() => inputRef.current?.click()}
      >
        <ToolbarIcon src={importIcon} />
        {t("common.import")}
      </button>
      <input
        ref={inputRef}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={onPick}
      />
      {pending ? (
        <div
          className="confirm-overlay"
          onClick={() => (busy ? null : setPending(null))}
          onDoubleClick={(event) => event.stopPropagation()}
        >
          <div
            className="confirm-dialog"
            onClick={(event) => event.stopPropagation()}
            onDoubleClick={(event) => event.stopPropagation()}
          >
            <h3>{t("common.import")}</h3>
            <p>{t("transfer.replaceAsk")}</p>
            <div className="confirm-actions">
              <button className="btn btn-ghost" type="button" disabled={busy} onClick={() => setPending(null)}>
                {t("common.cancel")}
              </button>
              <button className="btn btn-primary" type="button" disabled={busy} onClick={confirmImport}>
                {busy ? t("common.importing") : t("common.ok")}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
