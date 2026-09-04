import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { createTask, deleteTask, listTasks, updateTask } from "@/services/taskService.js";
import { cancelOrder, getActiveOrder, startOrder } from "@/services/agvService.js";
import { countBlocks } from "@/components/tasks/blockModel.js";
import { ROUTES } from "@/constants/config.js";
import { usePrefs } from "@/hooks/usePrefs.js";

export function TaskList() {
  const { t } = usePrefs();
  const navigate = useNavigate();
  const [tasks, setTasks] = useState([]);
  const [active, setActive] = useState(null);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState("");
  const [editingId, setEditingId] = useState("");
  const [draftName, setDraftName] = useState("");
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteCode, setDeleteCode] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const [startTarget, setStartTarget] = useState(null);

  async function refresh() {
    try {
      const [taskList, activeRes] = await Promise.all([listTasks(), getActiveOrder()]);
      setTasks(taskList);
      setActive(activeRes.active || null);
      setError("");
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    refresh();
  }, []);

  const runningTaskId = active?.task_id || null;
  const locked = Boolean(runningTaskId);

  async function addTask() {
    if (locked) return;
    const task = await createTask({ name: `Order ${tasks.length + 1}`, blocks: [] });
    setTasks((current) => [...current, task]);
  }

  function askDelete(event, task) {
    event.stopPropagation();
    if (locked) return;
    setDeleteTarget(task);
    setDeleteCode("");
    setDeleteError("");
  }

  function closeDeleteConfirm() {
    setDeleteTarget(null);
    setDeleteCode("");
    setDeleteError("");
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    if (deleteCode.trim() !== "1234") {
      setDeleteError(t("semi.badCode"));
      return;
    }
    try {
      await deleteTask(deleteTarget.id);
      setTasks((current) => current.filter((task) => task.id !== deleteTarget.id));
      closeDeleteConfirm();
    } catch (err) {
      setDeleteError(err.message);
    }
  }

  function openEditor(id) {
    if (editingId) return;
    if (locked && runningTaskId !== id) return;
    if (runningTaskId === id) return;
    navigate(ROUTES.taskEditor(id));
  }

  function beginRename(event, task) {
    event.stopPropagation();
    if (locked) return;
    setEditingId(task.id);
    setDraftName(task.name || "");
  }

  async function commitRename(task) {
    if (editingId !== task.id) return;
    const nextName = draftName.trim() || task.name;
    setEditingId("");
    if (nextName === task.name) return;
    try {
      const saved = await updateTask(task.id, { name: nextName, blocks: task.blocks });
      setTasks((current) => current.map((item) => (item.id === task.id ? saved : item)));
    } catch (err) {
      setError(err.message);
      await refresh();
    }
  }

  function askStart(event, task) {
    event.stopPropagation();
    if (locked) return;
    setStartTarget(task);
    setError("");
  }

  function closeStartConfirm() {
    setStartTarget(null);
  }

  async function confirmStart() {
    if (!startTarget) return;
    const task = startTarget;
    setStartTarget(null);
    setBusyId(task.id);
    setError("");
    try {
      const result = await startOrder(task.id);
      setActive({
        id: result.runId,
        order_id: result.orderId,
        task_id: result.taskId,
        order_name: result.orderName,
        status: result.status,
      });
    } catch (err) {
      setError(err.message);
      await refresh();
    } finally {
      setBusyId("");
    }
  }

  async function onCancel(event, task) {
    event.stopPropagation();
    setBusyId(task.id);
    setError("");
    try {
      await cancelOrder(task.id);
      setActive(null);
    } catch (err) {
      setError(err.message);
      await refresh();
    } finally {
      setBusyId("");
    }
  }

  return (
    <section className="page-view">
      <div className="view-toolbar">
        <div>
          <h1>{t("nav.semi")}</h1>
          <p>{t("semi.lead")}</p>
        </div>
      </div>
      <div className="hint-bar">
        {t("semi.hint")}
      </div>
      {error ? (
        <p className="login-error show" style={{ margin: "0 20px 8px" }}>
          {error}
        </p>
      ) : null}
      <div className="task-grid">
        {tasks.map((task) => {
          const isRunning = runningTaskId === task.id;
          const isLocked = locked && !isRunning;
          const isEditing = editingId === task.id;
          return (
            <article
              key={task.id}
              className={
                "task-card" +
                (isRunning ? " is-running" : "") +
                (isLocked ? " is-locked" : "")
              }
              onDoubleClick={() => openEditor(task.id)}
              title={
                isRunning
                  ? `Running · ${active?.order_id || ""}`
                  : isLocked
                    ? t("semi.locked")
                    : t("semi.open")
              }
            >
              <div>
                <div className="task-card-top">
                  {isEditing ? (
                    <input
                      className="task-name-input"
                      value={draftName}
                      autoFocus
                      onClick={(event) => event.stopPropagation()}
                      onChange={(event) => setDraftName(event.target.value)}
                      onBlur={() => commitRename(task)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          event.currentTarget.blur();
                        }
                        if (event.key === "Escape") {
                          setEditingId("");
                          setDraftName(task.name || "");
                        }
                      }}
                    />
                  ) : (
                    <h3
                      className="task-name"
                      onClick={(event) => beginRename(event, task)}
                      title={t("semi.rename")}
                    >
                      {task.name}
                    </h3>
                  )}
                  {isRunning ? (
                    <span className="run-badge">
                      <span className="run-pulse" aria-hidden="true" />
                      Running
                    </span>
                  ) : null}
                </div>
                <div className="meta">{t("semi.blocks", { n: countBlocks(task.blocks) })}</div>
                {isRunning && active?.order_id ? (
                  <div className="meta order-id-line">{active.order_id}</div>
                ) : null}
              </div>
              <div className="task-card-actions">
                {isRunning ? (
                  <button
                    className="btn btn-danger"
                    type="button"
                    disabled={busyId === task.id}
                    onClick={(event) => onCancel(event, task)}
                  >
                    {busyId === task.id ? t("semi.canceling") : t("common.cancel")}
                  </button>
                ) : (
                  <>
                    <button
                      className="btn btn-primary"
                      type="button"
                      disabled={isLocked || busyId === task.id}
                      onClick={(event) => askStart(event, task)}
                    >
                      {busyId === task.id ? "Starting..." : "Start"}
                    </button>
                    <button
                      className="btn btn-danger"
                      type="button"
                      disabled={isLocked}
                      onClick={(event) => askDelete(event, task)}
                    >
                      {t("common.delete")}
                    </button>
                  </>
                )}
              </div>
            </article>
          );
        })}
        <button
          className={"task-card add" + (locked ? " is-locked" : "")}
          type="button"
          onClick={addTask}
          disabled={locked}
        >
          <span className="plus">+</span>
          <strong>{t("semi.create")}</strong>
          <span>{t("semi.createHint")}</span>
        </button>
      </div>

      {startTarget ? (
        <div
          className="confirm-overlay"
          onClick={closeStartConfirm}
          onDoubleClick={(event) => event.stopPropagation()}
        >
          <div
            className="confirm-dialog"
            tabIndex={-1}
            ref={(node) => node?.focus()}
            onClick={(event) => event.stopPropagation()}
            onDoubleClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => {
              const key = event.key.toLowerCase();
              if (key === "y" || key === "enter") {
                event.preventDefault();
                confirmStart();
              }
              if (key === "n" || key === "escape") {
                event.preventDefault();
                closeStartConfirm();
              }
            }}
          >
            <h3>Start Confirm</h3>
            <p>
              {t("semi.startAsk", { name: startTarget.name })}
            </p>
            <div className="confirm-actions">
              <button className="btn btn-ghost" type="button" onClick={closeStartConfirm}>
                No
              </button>
              <button className="btn btn-primary" type="button" onClick={confirmStart}>
                Yes
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {deleteTarget ? (
        <div
          className="confirm-overlay"
          onClick={closeDeleteConfirm}
          onDoubleClick={(event) => event.stopPropagation()}
        >
          <div
            className="confirm-dialog"
            onClick={(event) => event.stopPropagation()}
            onDoubleClick={(event) => event.stopPropagation()}
          >
            <h3>{t("semi.deleteTitle")}</h3>
            <p>
              {t("semi.deleteAsk", { name: deleteTarget.name })}
            </p>
            <div className="field">
              <label htmlFor="delete-code">{t("semi.deleteCode")}</label>
              <input
                id="delete-code"
                type="password"
                inputMode="numeric"
                autoFocus
                value={deleteCode}
                onChange={(event) => {
                  setDeleteCode(event.target.value);
                  setDeleteError("");
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    confirmDelete();
                  }
                  if (event.key === "Escape") closeDeleteConfirm();
                }}
                placeholder={t("semi.deletePh")}
              />
            </div>
            {deleteError ? <p className="login-error show">{deleteError}</p> : null}
            <div className="confirm-actions">
              <button className="btn btn-ghost" type="button" onClick={closeDeleteConfirm}>
                {t("common.cancel")}
              </button>
              <button className="btn btn-danger" type="button" onClick={confirmDelete}>
                {t("semi.deleteOrder")}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
