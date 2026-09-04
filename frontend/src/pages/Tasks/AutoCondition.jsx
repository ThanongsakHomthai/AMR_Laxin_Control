import { useEffect, useState } from "react";
import { listTasks } from "@/services/taskService.js";
import { getAutoCondition, saveAutoCondition } from "@/services/autoConditionService.js";
import { AutoConditionWorkspace } from "@/components/tasks/AutoConditionWorkspace.jsx";
import { usePrefs } from "@/hooks/usePrefs.js";

export function AutoCondition() {
  const { t } = usePrefs();
  const [tasks, setTasks] = useState([]);
  const [groups, setGroups] = useState([]);
  const [buttons, setButtons] = useState([]);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [locked, setLocked] = useState(true);
  const [busy, setBusy] = useState(false);

  async function load() {
    const [taskList, condition] = await Promise.all([listTasks(), getAutoCondition()]);
    setTasks(Array.isArray(taskList) ? taskList : []);
    setGroups(Array.isArray(condition?.groups) ? condition.groups : []);
    setButtons(Array.isArray(condition?.buttons) ? condition.buttons : []);
  }

  useEffect(() => {
    load().catch((err) => setError(err.message));
  }, []);

  async function save() {
    if (locked || busy) return;
    setBusy(true);
    setError("");
    try {
      const next = await saveAutoCondition({ groups });
      setGroups(Array.isArray(next?.groups) ? next.groups : groups);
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
    <section className={"page-view" + (locked ? " is-locked-editor" : "")}>
      <div className="view-toolbar">
        <div>
          <h1>{t("nav.auto")}</h1>
          <p>
            {saved
              ? t("common.saved")
              : locked
                ? t("auto.locked")
                : t("auto.editHint")}
          </p>
        </div>
        <div className="toolbar-actions">
          {locked ? (
            <button
              className="btn btn-ghost"
              type="button"
              onClick={() => {
                setLocked(false);
                getAutoCondition()
                  .then((condition) => setButtons(Array.isArray(condition?.buttons) ? condition.buttons : []))
                  .catch((err) => setError(err.message));
              }}
            >
              {t("common.edit")}
            </button>
          ) : (
            <button className="btn btn-primary" type="button" disabled={busy} onClick={save}>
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
        buttons={buttons}
        locked={locked}
        onChange={(nextGroups) => {
          if (!locked) setGroups(nextGroups);
        }}
      />
    </section>
  );
}
