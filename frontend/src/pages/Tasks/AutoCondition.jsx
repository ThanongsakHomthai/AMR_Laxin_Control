import { useEffect, useState } from "react";
import editIcon from "@/assets/icons/edit.png";
import saveIcon from "@/assets/icons/save.png";
import { listTasks } from "@/services/taskService.js";
import { getAutoCondition, saveAutoCondition } from "@/services/autoConditionService.js";
import { MonitorRunLockOverlay } from "@/components/MonitorRunLockOverlay.jsx";
import { AutoConditionWorkspace } from "@/components/tasks/AutoConditionWorkspace.jsx";
import { JsonTransferButtons } from "@/components/JsonTransferButtons.jsx";
import { useMonitorRunning } from "@/hooks/useMonitorRunning.js";
import { usePrefs } from "@/hooks/usePrefs.js";
import { TRANSFER_KINDS } from "@/utils/jsonTransfer.js";

export function AutoCondition() {
  const { t } = usePrefs();
  const monitorRunning = useMonitorRunning();
  const [tasks, setTasks] = useState([]);
  const [groups, setGroups] = useState([]);
  const [surfaces, setSurfaces] = useState([]);
  const [buttons, setButtons] = useState([]);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [locked, setLocked] = useState(true);
  const [busy, setBusy] = useState(false);

  async function load() {
    const [taskList, condition] = await Promise.all([listTasks(), getAutoCondition()]);
    setTasks(Array.isArray(taskList) ? taskList : []);
    setGroups(Array.isArray(condition?.groups) ? condition.groups : []);
    setSurfaces(Array.isArray(condition?.surfaces) ? condition.surfaces : []);
    setButtons(Array.isArray(condition?.buttons) ? condition.buttons : []);
  }

  useEffect(() => {
    load().catch((err) => setError(err.message));
  }, []);

  async function save() {
    if (monitorRunning || locked || busy) return;
    setBusy(true);
    setError("");
    try {
      const next = await saveAutoCondition({ groups, surfaces });
      setGroups(Array.isArray(next?.groups) ? next.groups : groups);
      setSurfaces(Array.isArray(next?.surfaces) ? next.surfaces : surfaces);
      setSaved(true);
      setLocked(true);
      setTimeout(() => setSaved(false), 1500);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={"page-view" + (locked ? " is-locked-editor" : "") + (monitorRunning ? " page-view--run-locked" : "")}>
      <div className="view-toolbar">
        <div>
          <h1>{t("nav.auto")}</h1>
          <p className={saved || locked ? undefined : "ui-hint"}>
            {saved
              ? t("common.saved")
              : locked
                ? t("auto.locked")
                : t("auto.editHint")}
          </p>
        </div>
        <div className="toolbar-actions">
          <JsonTransferButtons
            expectedKind={TRANSFER_KINDS.autoCondition}
            filenamePrefix="aitech-auto-condition"
            importDisabled={monitorRunning}
            buildExport={() => ({
              kind: TRANSFER_KINDS.autoCondition,
              version: 1,
              exportedAt: new Date().toISOString(),
              groups,
              surfaces,
            })}
            onImport={async (data) => {
              const next = await saveAutoCondition({
                groups: Array.isArray(data.groups) ? data.groups : [],
                surfaces: Array.isArray(data.surfaces) ? data.surfaces : [],
              });
              setGroups(Array.isArray(next?.groups) ? next.groups : []);
              setSurfaces(Array.isArray(next?.surfaces) ? next.surfaces : []);
              setLocked(true);
              setSaved(true);
              setTimeout(() => setSaved(false), 1500);
            }}
            onError={(message) => setError(message)}
          />
          {locked ? (
            <button
              className="btn btn-ghost toolbar-icon-btn"
              type="button"
              disabled={monitorRunning}
              onClick={() => {
                if (monitorRunning) return;
                setLocked(false);
                getAutoCondition()
                  .then((condition) => setButtons(Array.isArray(condition?.buttons) ? condition.buttons : []))
                  .catch((err) => setError(err.message));
              }}
            >
              <img src={editIcon} alt="" />
              {t("common.edit")}
            </button>
          ) : (
            <button className="btn btn-primary toolbar-icon-btn is-badge" type="button" disabled={busy} onClick={save}>
              <img src={saveIcon} alt="" />
              {busy ? t("common.saving") : t("common.save")}
            </button>
          )}
        </div>
      </div>
      {error ? (
        <p className="login-error show" style={{ margin: "0 20px 8px" }}>
          {error}
        </p>
      ) : null}
      <AutoConditionWorkspace
        tasks={tasks}
        groups={groups}
        surfaces={surfaces}
        buttons={buttons}
        locked={locked || monitorRunning}
        onChange={(next) => {
          if (monitorRunning) return;
          const nextGroups = Array.isArray(next?.groups) ? next.groups : groups;
          const nextSurfaces = Array.isArray(next?.surfaces) ? next.surfaces : surfaces;
          setGroups(nextGroups);
          setSurfaces(nextSurfaces);
          if (locked) {
            saveAutoCondition({ groups: nextGroups, surfaces: nextSurfaces })
              .then((savedNext) => {
                if (Array.isArray(savedNext?.groups)) setGroups(savedNext.groups);
                if (Array.isArray(savedNext?.surfaces)) setSurfaces(savedNext.surfaces);
              })
              .catch((err) => setError(err.message));
          }
        }}
      />
      {monitorRunning ? <MonitorRunLockOverlay /> : null}
    </section>
  );
}
