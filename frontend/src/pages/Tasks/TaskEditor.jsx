import { useEffect, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import backIcon from "@/assets/icons/arrow-left.svg";
import saveIcon from "@/assets/icons/save.svg";
import { ToolbarIcon } from "@/components/ToolbarIcon.jsx";
import { getTask, updateTask } from "@/services/taskService.js";
import { getActiveOrder } from "@/services/agvService.js";
import { MonitorRunLockOverlay } from "@/components/MonitorRunLockOverlay.jsx";
import { BlockWorkspace } from "@/components/tasks/BlockWorkspace.jsx";
import { ROUTES } from "@/constants/config.js";
import { useMonitorRunning } from "@/hooks/useMonitorRunning.js";
import { usePrefs } from "@/hooks/usePrefs.js";
import { readTaskFocus, writeTaskFocus } from "@/utils/pager.js";

export function TaskEditor() {
  const { t } = usePrefs();
  const monitorRunning = useMonitorRunning();
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [task, setTask] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [locked, setLocked] = useState(false);
  const [lockReason, setLockReason] = useState("");
  const [saveError, setSaveError] = useState("");

  useEffect(() => {
    Promise.all([getTask(id), getActiveOrder()])
      .then(([taskData, activeRes]) => {
        setTask(taskData);
        const active = activeRes.active;
        if (active) {
          setLocked(true);
          setLockReason(
            active.task_id === id
              ? t("editor.lockSelf")
              : t("editor.lockOther", { name: active.order_name || active.order_id })
          );
        }
      })
      .catch((err) => setError(err.message));
  }, [id, t]);

  function listState(savedId = "") {
    const page = Number(location.state?.taskPage) || readTaskFocus().page || 1;
    if (savedId) writeTaskFocus({ page, savedId });
    return savedId ? { taskPage: page, savedId } : { taskPage: page };
  }

  function backToList() {
    navigate(ROUTES.tasks, { state: listState() });
  }

  async function save() {
    if (!task || locked || monitorRunning || busy) return;
    setBusy(true);
    setSaveError("");
    try {
      await updateTask(id, { name: task.name, blocks: task.blocks });
      navigate(ROUTES.tasks, { state: listState(id) });
    } catch (err) {
      setSaveError(err.message);
      setBusy(false);
    }
  }

  if (error) {
    return (
      <section className="page-view">
        <div className="view-toolbar">
          <div>
            <h1>{t("editor.missing")}</h1>
            <p>{error}</p>
          </div>
          <button className="btn btn-ghost toolbar-icon-btn" type="button" onClick={backToList}>
            <ToolbarIcon src={backIcon} />
            {t("editor.backList")}
          </button>
        </div>
      </section>
    );
  }

  if (!task) return null;

  return (
    <section
      className={
        "page-view" +
        (locked || monitorRunning ? " is-locked-editor" : "") +
        (monitorRunning ? " page-view--run-locked" : "")
      }
    >
      <div className="view-toolbar">
        <div>
          <h1>{t("editor.title")}</h1>
          <p className={saveError || locked ? undefined : "ui-hint"}>
            {saveError || (locked ? lockReason : t("editor.hint"))}
          </p>
        </div>
        <div className="toolbar-actions">
          <input
            className="name-input"
            value={task.name}
            disabled={locked}
            onChange={(event) => setTask({ ...task, name: event.target.value })}
          />
          <button className="btn btn-ghost toolbar-icon-btn" type="button" onClick={backToList}>
            <ToolbarIcon src={backIcon} />
            {t("common.back")}
          </button>
          <button className="btn btn-primary toolbar-icon-btn is-badge" type="button" onClick={save} disabled={locked || busy}>
            <ToolbarIcon src={saveIcon} />
            {busy ? t("common.saving") : t("common.save")}
          </button>
        </div>
      </div>
      <div className="editor-lock-wrap">
        {locked ? <div className="editor-lock-mask">{lockReason}</div> : null}
        <BlockWorkspace
          blocks={task.blocks || []}
          onChange={(blocks) => {
            if (!locked && !monitorRunning) setTask({ ...task, blocks });
          }}
        />
      </div>
      {monitorRunning ? <MonitorRunLockOverlay /> : null}
    </section>
  );
}
