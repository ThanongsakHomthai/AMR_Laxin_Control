import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { getTask, updateTask } from "@/services/taskService.js";
import { getActiveOrder } from "@/services/agvService.js";
import { BlockWorkspace } from "@/components/tasks/BlockWorkspace.jsx";
import { ROUTES } from "@/constants/config.js";
import { usePrefs } from "@/hooks/usePrefs.js";

export function TaskEditor() {
  const { t } = usePrefs();
  const { id } = useParams();
  const navigate = useNavigate();
  const [task, setTask] = useState(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [locked, setLocked] = useState(false);
  const [lockReason, setLockReason] = useState("");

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

  async function save() {
    if (!task || locked) return;
    const next = await updateTask(id, { name: task.name, blocks: task.blocks });
    setTask(next);
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  }

  if (error) {
    return (
      <section className="page-view">
        <div className="view-toolbar">
          <div>
            <h1>{t("editor.missing")}</h1>
            <p>{error}</p>
          </div>
          <button className="btn btn-ghost" type="button" onClick={() => navigate(ROUTES.tasks)}>
            {t("editor.backList")}
          </button>
        </div>
      </section>
    );
  }

  if (!task) return null;

  return (
    <section className={"page-view" + (locked ? " is-locked-editor" : "")}>
      <div className="view-toolbar">
        <div>
          <h1>{t("editor.title")}</h1>
          <p>{locked ? lockReason : t("editor.hint")}</p>
        </div>
        <div className="toolbar-actions">
          <input
            className="name-input"
            value={task.name}
            disabled={locked}
            onChange={(event) => setTask({ ...task, name: event.target.value })}
          />
          <button className="btn btn-ghost" type="button" onClick={() => navigate(ROUTES.tasks)}>
            {t("common.back")}
          </button>
          <button className="btn btn-primary" type="button" onClick={save} disabled={locked}>
            {saved ? t("common.saved") : t("common.save")}
          </button>
        </div>
      </div>
      <div className="editor-lock-wrap">
        {locked ? <div className="editor-lock-mask">{lockReason}</div> : null}
        <BlockWorkspace
          blocks={task.blocks || []}
          onChange={(blocks) => {
            if (!locked) setTask({ ...task, blocks });
          }}
        />
      </div>
    </section>
  );
}
