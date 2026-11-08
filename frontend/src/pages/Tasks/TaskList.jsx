import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { createTask, deleteTask, importTasks, listTasks, updateTask } from "@/services/taskService.js";
import { cancelOrder, getActiveOrder, startOrder } from "@/services/agvService.js";
import { cloneBlockWithNewIds, countBlocks } from "@/components/tasks/blockModel.js";
import { IotPager } from "@/components/IotPager.jsx";
import { ROUTES } from "@/constants/config.js";
import { MonitorRunLockOverlay } from "@/components/MonitorRunLockOverlay.jsx";
import { useMonitorRunning } from "@/hooks/useMonitorRunning.js";
import { usePrefs } from "@/hooks/usePrefs.js";
import { paginateTaskGrid, readTaskFocus, taskPageForIndex, writeTaskFocus } from "@/utils/pager.js";
import { TRANSFER_KINDS } from "@/utils/jsonTransfer.js";
import { JsonTransferButtons } from "@/components/JsonTransferButtons.jsx";

const TASK_GRID_PAGE_SLOTS = 18;
const TASK_CARD_CLIP_KIND = "aitech.task-card";

function cloneTaskBlocks(blocks) {
  return (Array.isArray(blocks) ? blocks : []).map((block) => cloneBlockWithNewIds(block)).filter(Boolean);
}

function uniqueCopyName(sourceName, names, t) {
  const used = new Set((names || []).map((name) => String(name || "").trim()));
  const base = String(sourceName || "").trim() || "Order";
  const first = t("semi.copyName", { name: base });
  if (!used.has(first)) return first;
  let n = 2;
  while (used.has(t("semi.copyNameN", { name: base, n }))) n += 1;
  return t("semi.copyNameN", { name: base, n });
}

function parseTaskCardClip(text) {
  try {
    const data = JSON.parse(String(text || ""));
    if (data?.kind !== TASK_CARD_CLIP_KIND || !Array.isArray(data.blocks)) return null;
    return {
      name: String(data.name || ""),
      blocks: data.blocks,
      cardFill: data.cardFill || "",
      cardInk: data.cardInk || "",
      cardMark: Boolean(data.cardMark),
    };
  } catch {
    return null;
  }
}

function inkOnFill(fill) {
  const hex = String(fill || "").replace("#", "");
  if (!/^[0-9a-f]{6}$/i.test(hex)) return "";
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? "#0b1220" : "#f8fafc";
}

export function TaskList() {
  const { t } = usePrefs();
  const monitorRunning = useMonitorRunning();
  const navigate = useNavigate();
  const location = useLocation();
  const openedFocus = readTaskFocus();
  const incomingPage = Number(location.state?.taskPage) || openedFocus.page || 1;
  const incomingSaved = String(location.state?.savedId || openedFocus.savedId || "");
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
  const [taskPage, setTaskPage] = useState(incomingPage);
  const [selectedId, setSelectedId] = useState(incomingSaved);
  const [recentId, setRecentId] = useState(incomingSaved);
  const [loaded, setLoaded] = useState(false);
  const clipboardRef = useRef(null);
  const paintTimers = useRef(new Map());
  const paintChain = useRef(new Map());
  const aliveRef = useRef(true);
  const tasksRef = useRef(tasks);
  const jumpedRef = useRef(false);
  tasksRef.current = tasks;

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  const { pagedTasks, showAdd, pageCount, safePage } = paginateTaskGrid(tasks, taskPage, TASK_GRID_PAGE_SLOTS);

  async function refresh() {
    try {
      const [taskList, activeRes] = await Promise.all([listTasks(), getActiveOrder()]);
      setTasks(taskList);
      setActive(activeRes.active || null);
      setError("");
      setLoaded(true);
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    refresh();
  }, []);

  useEffect(() => {
    if (!loaded) return;
    if (!jumpedRef.current) {
      const justSaved = String(location.state?.savedId || "");
      if (justSaved) {
        const index = tasks.findIndex((item) => item.id === justSaved);
        if (index >= 0) {
          jumpedRef.current = true;
          setTaskPage(taskPageForIndex(index, TASK_GRID_PAGE_SLOTS));
          setSelectedId(justSaved);
          return;
        }
      }
      jumpedRef.current = true;
    }
    setTaskPage((page) => Math.min(page, pageCount));
  }, [loaded, tasks, pageCount, location.state]);

  const runningTaskId = active?.task_id || null;
  const locked = Boolean(runningTaskId);

  useEffect(() => {
    if (!runningTaskId) return undefined;
    const timer = setInterval(async () => {
      try {
        const activeRes = await getActiveOrder();
        setActive(activeRes.active || null);
      } catch {
        /* keep the running card until the next read succeeds */
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [runningTaskId]);

  useEffect(() => {
    function onKey(event) {
      if (editingId || deleteTarget || startTarget) return;
      if (event.target?.closest?.("input, textarea, select")) return;
      const mod = event.ctrlKey || event.metaKey;
      if (!mod) return;
      const key = String(event.key || "").toLowerCase();
      if (key === "c") {
        const task = tasksRef.current.find((item) => item.id === selectedId);
        if (!task) return;
        event.preventDefault();
        copyTaskCard(task);
        return;
      }
      if (key === "v") {
        event.preventDefault();
        pasteTaskCard();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editingId, deleteTarget, startTarget, selectedId, locked, t]);

  async function addTask() {
    if (locked) return;
    const task = await createTask({ name: `Order ${tasks.length + 1}`, blocks: [] });
    setTasks((current) => [...current, task]);
    setSelectedId(task.id);
  }

  function copyTaskCard(task) {
    if (!task) return;
    const payload = {
      kind: TASK_CARD_CLIP_KIND,
      name: task.name || "",
      blocks: task.blocks || [],
      cardFill: task.cardFill || "",
      cardInk: task.cardInk || "",
      cardMark: Boolean(task.cardMark),
    };
    clipboardRef.current = payload;
    setSelectedId(task.id);
    try {
      void navigator.clipboard.writeText(JSON.stringify(payload));
    } catch {
      /* memory clipboard still works */
    }
  }

  async function pasteTaskCard() {
    if (locked) return;
    let payload = clipboardRef.current;
    try {
      const fromClipboard = parseTaskCardClip(await navigator.clipboard.readText());
      if (fromClipboard) payload = fromClipboard;
    } catch {
      /* use in-memory copy */
    }
    if (!payload || !Array.isArray(payload.blocks)) {
      setError(t("semi.pasteEmpty"));
      return;
    }
    const current = tasksRef.current;
    const name = uniqueCopyName(payload.name, current.map((item) => item.name), t);
    setBusyId("paste");
    setError("");
    try {
      const task = await createTask({
        name,
        blocks: cloneTaskBlocks(payload.blocks),
        cardFill: payload.cardFill || "",
        cardInk: payload.cardInk || "",
        cardMark: Boolean(payload.cardMark),
      });
      const next = [...current, task];
      setTasks(next);
      setSelectedId(task.id);
      setTaskPage(paginateTaskGrid(next, 9999, TASK_GRID_PAGE_SLOTS).pageCount);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId("");
    }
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
    setSelectedId(id);
    writeTaskFocus({ page: safePage });
    navigate(ROUTES.taskEditor(id), { state: { taskPage: safePage } });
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
      setRecentId(task.id);
      setSelectedId(task.id);
      writeTaskFocus({ page: safePage, savedId: task.id });
    } catch (err) {
      setError(err.message);
      await refresh();
    }
  }

  function paintTask(task, patch) {
    if (locked && runningTaskId !== task.id) return;
    const current = tasksRef.current.find((item) => item.id === task.id) || task;
    const next = { ...current, ...patch };
    const list = tasksRef.current.map((item) => (item.id === task.id ? next : item));
    tasksRef.current = list;
    setTasks(list);
    const prev = paintTimers.current.get(task.id);
    if (prev) clearTimeout(prev);
    paintTimers.current.set(
      task.id,
      setTimeout(() => {
        paintTimers.current.delete(task.id);
        const latest = tasksRef.current.find((item) => item.id === task.id);
        if (!latest) return;
        const run = (paintChain.current.get(task.id) || Promise.resolve())
          .catch(() => {})
          .then(async () => {
            await updateTask(task.id, {
              cardFill: latest.cardFill || "",
              cardInk: latest.cardInk || "",
              cardMark: Boolean(latest.cardMark),
            });
          })
          .catch((err) => {
            if (!aliveRef.current) return;
            setError(err.message);
            refresh();
          });
        paintChain.current.set(task.id, run);
      }, 280)
    );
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
    <section className={"page-view task-list-page" + (monitorRunning ? " page-view--run-locked" : "")}>
      <div className="view-toolbar">
        <div>
          <h1>{t("nav.semi")}</h1>
          <p className="ui-hint">{t("semi.lead")}</p>
        </div>
        <div className="toolbar-actions">
          <JsonTransferButtons
            expectedKind={TRANSFER_KINDS.semiAuto}
            filenamePrefix="aitech-semi-auto"
            importDisabled={locked || monitorRunning}
            buildExport={() => ({
              kind: TRANSFER_KINDS.semiAuto,
              version: 1,
              exportedAt: new Date().toISOString(),
              tasks: tasks.map((task) => ({
                id: task.id,
                name: task.name,
                blocks: task.blocks || [],
                cardFill: task.cardFill || "",
                cardInk: task.cardInk || "",
                cardMark: Boolean(task.cardMark),
                createdAt: task.createdAt,
              })),
            })}
            onImport={async (data) => {
              const next = await importTasks(Array.isArray(data.tasks) ? data.tasks : []);
              setTasks(Array.isArray(next) ? next : []);
            }}
            onError={(message) => setError(message)}
          />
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
      <div className="task-grid-shell">
        <div className="task-grid">
        {pagedTasks.map((task) => {
          const isRunning = runningTaskId === task.id;
          const isLocked = locked && !isRunning;
          const isEditing = editingId === task.id;
          const nameInk = task.cardInk || (task.cardFill ? inkOnFill(task.cardFill) : "");
          return (
            <article
              key={task.id}
              className={
                "task-card" +
                (isRunning ? " is-running" : "") +
                (isLocked ? " is-locked" : "") +
                (selectedId === task.id ? " is-selected" : "") +
                (recentId === task.id ? " is-recent" : "") +
                (task.cardMark ? " is-marked" : "")
              }
              style={task.cardFill ? { background: task.cardFill } : undefined}
              onClick={() => setSelectedId(task.id)}
              onDoubleClick={() => openEditor(task.id)}
              title={
                isRunning
                  ? `Running · ${active?.order_id || ""}`
                  : isLocked
                    ? t("semi.locked")
                    : t("semi.open")
              }
            >
              <div className="task-card-body">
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
                      style={nameInk ? { color: nameInk } : undefined}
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
                  ) : recentId === task.id ? (
                    <span className="task-recent-badge">{t("semi.recentSaved")}</span>
                  ) : null}
                </div>
                <div className="meta">{t("semi.blocks", { n: countBlocks(task.blocks) })}</div>
                {isRunning && active?.order_id ? (
                  <div className="meta order-id-line">{active.order_id}</div>
                ) : null}
              </div>
              <div
                className="task-card-paint"
                onClick={(event) => event.stopPropagation()}
                onDoubleClick={(event) => event.stopPropagation()}
              >
                <label className={"task-swatch" + (task.cardFill ? " is-set" : "")} title={t("semi.cardFill")}>
                  <input
                    type="color"
                    aria-label={t("semi.cardFill")}
                    value={/^#[0-9a-f]{6}$/i.test(task.cardFill || "") ? task.cardFill : "#0f766e"}
                    disabled={isLocked}
                    onChange={(event) => paintTask(task, { cardFill: event.target.value })}
                  />
                </label>
                {task.cardFill ? (
                  <button
                    className="task-swatch-clear"
                    type="button"
                    disabled={isLocked}
                    title={t("semi.cardClear")}
                    onClick={() => paintTask(task, { cardFill: "" })}
                  >
                    ×
                  </button>
                ) : null}
                <label className={"task-swatch is-ink" + (task.cardInk ? " is-set" : "")} title={t("semi.cardInk")}>
                  <input
                    type="color"
                    aria-label={t("semi.cardInk")}
                    value={/^#[0-9a-f]{6}$/i.test(task.cardInk || "") ? task.cardInk : "#f8fafc"}
                    disabled={isLocked}
                    onChange={(event) => paintTask(task, { cardInk: event.target.value })}
                  />
                </label>
                {task.cardInk ? (
                  <button
                    className="task-swatch-clear"
                    type="button"
                    disabled={isLocked}
                    title={t("semi.cardClear")}
                    onClick={() => paintTask(task, { cardInk: "" })}
                  >
                    ×
                  </button>
                ) : null}
                <button
                  className={"task-mark-btn" + (task.cardMark ? " is-on" : "")}
                  type="button"
                  disabled={isLocked}
                  title={t("semi.cardMark")}
                  onClick={() => paintTask(task, { cardMark: !task.cardMark })}
                >
                  ✦
                </button>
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
        {showAdd ? (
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
        ) : null}
        </div>
        <IotPager
          page={safePage}
          pageCount={pageCount}
          onPageChange={setTaskPage}
          ariaLabel={t("semi.pager")}
        />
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
      {monitorRunning ? <MonitorRunLockOverlay /> : null}
    </section>
  );
}
