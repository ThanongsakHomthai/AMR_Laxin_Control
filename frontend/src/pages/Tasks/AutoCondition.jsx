import { useEffect, useRef, useState } from "react";
import editIcon from "@/assets/icons/pencil-square.svg";
import saveIcon from "@/assets/icons/save.svg";
import { ToolbarIcon } from "@/components/ToolbarIcon.jsx";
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
  const [modeEditing, setModeEditing] = useState(false);
  const [canvasWindow, setCanvasWindow] = useState(0);
  const [busy, setBusy] = useState(false);
  const saveGen = useRef(0);
  const saveChain = useRef(Promise.resolve());

  function enqueueSave(payload) {
    const id = ++saveGen.current;
    const run = saveChain.current.catch(() => {}).then(async () => {
      if (id !== saveGen.current) return null;
      try {
        const savedNext = await saveAutoCondition(payload);
        if (id !== saveGen.current) return null;
        if (Array.isArray(savedNext?.groups)) setGroups(savedNext.groups);
        if (Array.isArray(savedNext?.surfaces)) setSurfaces(savedNext.surfaces);
        setError("");
        return savedNext;
      } catch (err) {
        if (id !== saveGen.current) return null;
        throw err;
      }
    });
    saveChain.current = run.catch(() => {});
    return run;
  }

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

  function refreshButtons() {
    getAutoCondition()
      .then((condition) => setButtons(Array.isArray(condition?.buttons) ? condition.buttons : []))
      .catch((err) => setError(err.message));
  }

  function openCanvas(windowNo) {
    if (monitorRunning) return;
    setCanvasWindow(Number(windowNo) || 0);
    setModeEditing(false);
    setLocked(false);
    refreshButtons();
  }

  async function save() {
    if (monitorRunning || (locked && !modeEditing) || busy) return;
    setBusy(true);
    setError("");
    try {
      const next = await enqueueSave({ groups, surfaces });
      if (!next) return;
      setSaved(true);
      setLocked(true);
      setModeEditing(false);
      setCanvasWindow(0);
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
          <p className={saved || (locked && !modeEditing) ? undefined : "ui-hint"}>
            {saved
              ? t("common.saved")
              : !locked
                ? t("auto.editHint")
                : modeEditing
                  ? t("auto.modeEditHint")
                  : t("auto.locked")}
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
              const next = await enqueueSave({
                groups: Array.isArray(data.groups) ? data.groups : [],
                surfaces: Array.isArray(data.surfaces) ? data.surfaces : [],
              });
              if (!next) return;
              setLocked(true);
              setSaved(true);
              setTimeout(() => setSaved(false), 1500);
            }}
            onError={(message) => setError(message)}
          />
          {locked && !modeEditing ? (
            <button
              className="btn btn-ghost toolbar-icon-btn"
              type="button"
              disabled={monitorRunning}
              onClick={() => {
                if (monitorRunning) return;
                setModeEditing(true);
                refreshButtons();
              }}
            >
              <ToolbarIcon src={editIcon} />
              {t("common.edit")}
            </button>
          ) : (
            <button className="btn btn-primary toolbar-icon-btn is-badge" type="button" disabled={busy} onClick={save}>
              <ToolbarIcon src={saveIcon} />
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
        modeEditing={modeEditing && !monitorRunning}
        focusWindowNo={canvasWindow}
        onEditCanvas={openCanvas}
        onChange={(next) => {
          if (monitorRunning) return;
          const nextGroups = Array.isArray(next?.groups) ? next.groups : groups;
          const nextSurfaces = Array.isArray(next?.surfaces) ? next.surfaces : surfaces;
          setGroups(nextGroups);
          setSurfaces(nextSurfaces);
        }}
      />
      {monitorRunning ? <MonitorRunLockOverlay /> : null}
    </section>
  );
}
