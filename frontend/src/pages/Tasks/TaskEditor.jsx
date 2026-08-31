import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { getTask, updateTask } from "@/services/taskService.js";
import { getActiveOrder } from "@/services/agvService.js";
import { BlockWorkspace } from "@/components/tasks/BlockWorkspace.jsx";
import { ROUTES } from "@/constants/config.js";

export function TaskEditor() {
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
              ? "Order นี้กำลัง Running — แก้ไขไม่ได้จนกว่าจะยกเลิก"
              : `ถูกล็อกเพราะ ${active.order_name || active.order_id} กำลัง Running`
          );
        }
      })
      .catch((err) => setError(err.message));
  }, [id]);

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
            <h1>ไม่พบ Order</h1>
            <p>{error}</p>
          </div>
          <button className="btn btn-ghost" type="button" onClick={() => navigate(ROUTES.tasks)}>
            กลับไปรายการ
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
          <h1>แก้ไข Order Create Task</h1>
          <p>{locked ? lockReason : "ลำดับใต้ Main ตามการวาง · ลากสลับ Task / IO ได้"}</p>
        </div>
        <div className="toolbar-actions">
          <input
            className="name-input"
            value={task.name}
            disabled={locked}
            onChange={(event) => setTask({ ...task, name: event.target.value })}
          />
          <button className="btn btn-ghost" type="button" onClick={() => navigate(ROUTES.tasks)}>
            กลับ
          </button>
          <button className="btn btn-primary" type="button" onClick={save} disabled={locked}>
            {saved ? "บันทึกแล้ว" : "บันทึก"}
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
