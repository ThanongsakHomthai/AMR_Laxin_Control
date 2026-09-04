import { useCallback, useEffect, useRef, useState } from "react";
import { emptyIoState, serializeIoBlock } from "@aitech/shared";
import { countBlocks } from "@/components/tasks/blockModel.js";
import { newId } from "@/utils/id.js";
import { IoBlock } from "@/components/tasks/blocks.jsx";

const MIN_ZOOM = 0.4;
const MAX_ZOOM = 2.5;
const ZOOM_STEP = 0.1;

function clampZoom(value) {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(value * 100) / 100));
}

function isFormControl(target) {
  return Boolean(target?.closest?.("input, select, textarea, button, label, .io-chip"));
}

function isTriggerNode(node) {
  return node?.kind === "trigger";
}

function triggerSummary(node) {
  if (node?.triggerType === "io") return "Trigger · IO";
  if (node?.triggerType === "button") {
    const name = String(node.button?.name || "").trim();
    return name ? `Trigger · ${name}` : "Trigger · Button";
  }
  return "Trigger";
}

function createTriggerNode() {
  return {
    id: newId(),
    kind: "trigger",
    triggerType: "",
    io: { ...emptyIoState(), side: "inputs", outputs: {} },
    button: { item_id: "", name: "" },
  };
}

function createGroup(nodes) {
  return { id: newId(), nodes };
}

function cloneGroups(groups) {
  return groups.map((group) => ({ ...group, nodes: [...group.nodes] }));
}

function takeNode(groups, id) {
  let node = null;
  const next = [];
  for (const group of groups) {
    const index = group.nodes.findIndex((item) => item.id === id);
    if (index < 0) {
      next.push(group);
      continue;
    }
    node = group.nodes[index];
    const nodes = group.nodes.filter((item) => item.id !== id);
    if (nodes.length) next.push({ ...group, nodes });
  }
  return { groups: next, node };
}

function insertIntoGroup(group, node, beforeId) {
  const nodes = [...group.nodes];
  if (!beforeId) {
    nodes.push(node);
    return { ...group, nodes };
  }
  const index = nodes.findIndex((item) => item.id === beforeId);
  if (index < 0) nodes.push(node);
  else nodes.splice(index, 0, node);
  return { ...group, nodes };
}

function canPlace(group, node, beforeId) {
  const beforeIndex = beforeId ? group.nodes.findIndex((item) => item.id === beforeId) : group.nodes.length;
  const insertAt = beforeIndex < 0 ? group.nodes.length : beforeIndex;
  const hasTrigger = group.nodes.some(isTriggerNode);

  if (isTriggerNode(node)) {
    return !hasTrigger && insertAt === 0;
  }
  return !(hasTrigger && insertAt === 0);
}

function DropZone({
  groupId = "",
  beforeId = "",
  newGroup = false,
  accept = "both",
  dragKind = "",
  active,
  variant = "insert",
  label,
  className = "",
}) {
  const closed = Boolean(dragKind) && accept !== "both" && accept !== dragKind;
  const key = `${newGroup ? "new" : "g"}:${groupId}:${beforeId || "end"}`;
  return (
    <div
      className={
        "drop-zone" +
        (active ? " active" : "") +
        (closed ? " is-closed" : "") +
        (variant === "insert" ? " drop-slot" : " drop-empty") +
        (className ? ` ${className}` : "")
      }
      data-drop-key={key}
      data-drop-group={groupId}
      data-drop-before={beforeId || ""}
      data-drop-new-group={newGroup ? "1" : ""}
      data-drop-accept={accept}
    >
      {variant === "insert" ? (
        <span className="score-line" aria-hidden="true">
          <span className="score-pip" />
        </span>
      ) : (
        label
      )}
    </div>
  );
}

function serializePreviewNode(node, taskMap, index) {
  if (isTriggerNode(node)) {
    const entry = {
      seq: index + 1,
      kind: "trigger",
      triggerType: node.triggerType || "",
    };
    if (node.triggerType === "io") {
      entry.io = serializeIoBlock({ payload: node.io || emptyIoState() });
    }
    if (node.triggerType === "button") {
      entry.button = {
        item_id: node.button?.item_id || "",
        name: node.button?.name || "",
      };
    }
    return entry;
  }
  const task = taskMap.get(node.taskId);
  return {
    seq: index + 1,
    kind: "task",
    taskId: node.taskId,
    name: task?.name || "(ถูกลบแล้ว)",
    blocks: countBlocks(task?.blocks),
  };
}

function TriggerCanvasCard({ node, buttons = [], onPatch, onMoveDrag, locked = false }) {
  const triggerType = node.triggerType || "";
  const selectedId = String(node.button?.item_id || "");
  const options = Array.isArray(buttons) ? [...buttons] : [];
  if (selectedId && !options.some((item) => item.item_id === selectedId)) {
    options.unshift({
      item_id: selectedId,
      name: node.button?.name || selectedId,
    });
  }

  return (
    <article className="auto-canvas-card auto-trigger-card">
      <div
        className="auto-canvas-top"
        draggable={!locked}
        onDragStart={(event) => {
          if (locked || event.target.closest("button, select, input")) {
            event.preventDefault();
            return;
          }
          onMoveDrag?.(event);
          event.dataTransfer.setData("text/plain", `move:${node.id}`);
          event.dataTransfer.effectAllowed = "move";
        }}
      >
        <h3>Trigger</h3>
        {locked ? null : (
          <button className="block-remove" type="button" data-remove={node.id} aria-label="ลบ">
            ×
          </button>
        )}
      </div>
      <div className="trigger-type-picks">
        <button
          type="button"
          className={"trigger-type-btn" + (triggerType === "io" ? " active" : "")}
          disabled={locked}
          onClick={() =>
            onPatch({
              triggerType: "io",
              io: { ...emptyIoState(), ...(node.io || {}), side: "inputs", outputs: {} },
            })
          }
        >
          IO trigger
        </button>
        <button
          type="button"
          className={"trigger-type-btn" + (triggerType === "button" ? " active" : "")}
          disabled={locked}
          onClick={() =>
            onPatch({
              triggerType: "button",
              button: node.button || { item_id: "", name: "" },
            })
          }
        >
          Button trigger
        </button>
      </div>
      {triggerType === "io" ? (
        <div className={locked ? "is-locked-io" : ""}>
          <IoBlock
            hideRemove
            inputOnly
            title="IO trigger"
            block={{ id: node.id, kind: "io", payload: { ...emptyIoState(), ...(node.io || {}), side: "inputs" } }}
            onChange={(next) => {
              if (!locked) onPatch({ io: { ...next.payload, side: "inputs", outputs: {} } });
            }}
          />
        </div>
      ) : null}
      {triggerType === "button" ? (
        <label className="auto-button-field">
          <span>ปุ่มจาก Monitor</span>
          <select
            disabled={locked}
            value={selectedId}
            onChange={(event) => {
              const item = options.find((row) => row.item_id === event.target.value);
              onPatch({
                button: item
                  ? { item_id: item.item_id, name: item.name || item.item_id }
                  : { item_id: "", name: "" },
              });
            }}
          >
            <option value="">{options.length ? "เลือกปุ่ม" : "ยังไม่มีปุ่ม type button"}</option>
            {options.map((item) => (
              <option key={item.item_id} value={item.item_id}>
                {item.name || item.item_id}
              </option>
            ))}
          </select>
        </label>
      ) : null}
    </article>
  );
}

export function AutoConditionWorkspace({ tasks, groups, buttons = [], onChange, locked = false }) {
  const [activeDrop, setActiveDrop] = useState("");
  const [dragging, setDragging] = useState(false);
  const [dragKind, setDragKind] = useState("");
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [panning, setPanning] = useState(false);
  const viewportRef = useRef(null);
  const panRef = useRef({ active: false, startX: 0, startY: 0, originX: 0, originY: 0 });
  const viewRef = useRef({ zoom: 1, pan: { x: 0, y: 0 } });
  viewRef.current = { zoom, pan };

  const taskMap = new Map(tasks.map((task) => [task.id, task]));

  function parsePayload(data) {
    if (data === "trigger-node") return { mode: "create-trigger" };
    if (data.startsWith("task-node:")) return { mode: "create", taskId: data.slice(10) };
    if (data.startsWith("move:")) return { mode: "move", id: data.slice(5) };
    return null;
  }

  function applyDrop(event) {
    event.preventDefault();
    setActiveDrop("");
    setDragging(false);
    setDragKind("");
    if (locked) return;
    const zone = event.target.closest("[data-drop-key]");
    if (!zone || zone.classList.contains("is-closed")) return;
    const payload = parsePayload(event.dataTransfer.getData("text/plain"));
    if (!payload) return;

    const newGroup = zone.dataset.dropNewGroup === "1";
    const groupId = zone.dataset.dropGroup || "";
    const beforeId = zone.dataset.dropBefore || "";
    const accept = zone.dataset.dropAccept || "both";

    if (payload.mode === "move" && beforeId === payload.id && !newGroup) return;

    let next = cloneGroups(groups);
    let child = null;
    if (payload.mode === "create-trigger") {
      child = createTriggerNode();
    } else if (payload.mode === "create") {
      const task = taskMap.get(payload.taskId);
      if (!task) return;
      child = { id: newId(), kind: "task", taskId: task.id };
    } else {
      const taken = takeNode(next, payload.id);
      next = taken.groups;
      child = taken.node;
      if (!child) return;
    }

    const kind = isTriggerNode(child) ? "trigger" : "task";
    if (accept !== "both" && accept !== kind) return;

    if (newGroup || !groupId) {
      const group = createGroup([child]);
      if (!groupId) {
        next.push(group);
      } else {
        const index = next.findIndex((item) => item.id === groupId);
        if (index < 0) next.push(group);
        else next.splice(index, 0, group);
      }
      onChange(next);
      return;
    }

    const index = next.findIndex((item) => item.id === groupId);
    if (index < 0) {
      next.push(createGroup([child]));
      onChange(next);
      return;
    }

    const group = next[index];
    if (!canPlace(group, child, beforeId)) return;
    next[index] = insertIntoGroup(group, child, beforeId);
    onChange(next);
  }

  function patchNode(id, patch) {
    if (locked) return;
    onChange(
      groups.map((group) => ({
        ...group,
        nodes: group.nodes.map((item) => (item.id === id ? { ...item, ...patch } : item)),
      }))
    );
  }

  function startMoveDrag(event, node) {
    if (locked || isFormControl(event.target)) {
      event.preventDefault();
      return;
    }
    setDragKind(isTriggerNode(node) ? "trigger" : "task");
    event.dataTransfer.setData("text/plain", `move:${node.id}`);
    event.dataTransfer.effectAllowed = "move";
  }

  const zoomAtPoint = useCallback((nextZoom, clientX, clientY) => {
    const viewport = viewportRef.current;
    const { zoom: currentZoom, pan: currentPan } = viewRef.current;
    if (!viewport) {
      setZoom(nextZoom);
      return;
    }
    const rect = viewport.getBoundingClientRect();
    const mx = clientX - rect.left;
    const my = clientY - rect.top;
    const worldX = (mx - currentPan.x) / currentZoom;
    const worldY = (my - currentPan.y) / currentZoom;
    setPan({ x: mx - worldX * nextZoom, y: my - worldY * nextZoom });
    setZoom(nextZoom);
  }, []);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return undefined;
    function onWheel(event) {
      event.preventDefault();
      const { zoom: currentZoom } = viewRef.current;
      const next = clampZoom(currentZoom + (event.deltaY > 0 ? -ZOOM_STEP : ZOOM_STEP));
      if (next === currentZoom) return;
      zoomAtPoint(next, event.clientX, event.clientY);
    }
    viewport.addEventListener("wheel", onWheel, { passive: false });
    return () => viewport.removeEventListener("wheel", onWheel);
  }, [zoomAtPoint]);

  function onPointerDown(event) {
    const onEmpty =
      event.target === event.currentTarget ||
      event.target.classList?.contains("canvas-surface") ||
      event.target.classList?.contains("canvas-world") ||
      event.target.classList?.contains("auto-groups");
    const middle = event.button === 1;
    const altPan = event.button === 0 && event.altKey;
    if (!middle && !altPan && !onEmpty) return;
    if (event.button !== 0 && event.button !== 1) return;
    event.preventDefault();
    panRef.current = {
      active: true,
      startX: event.clientX,
      startY: event.clientY,
      originX: pan.x,
      originY: pan.y,
    };
    setPanning(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onPointerMove(event) {
    if (!panRef.current.active) return;
    setPan({
      x: panRef.current.originX + (event.clientX - panRef.current.startX),
      y: panRef.current.originY + (event.clientY - panRef.current.startY),
    });
  }

  function onPointerUp(event) {
    if (!panRef.current.active) return;
    panRef.current.active = false;
    setPanning(false);
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      /* ignore */
    }
  }

  function zoomBy(step) {
    const viewport = viewportRef.current;
    if (!viewport) {
      setZoom((z) => clampZoom(z + step));
      return;
    }
    const rect = viewport.getBoundingClientRect();
    zoomAtPoint(clampZoom(zoom + step), rect.left + rect.width / 2, rect.top + rect.height / 2);
  }

  function onDragOver(event) {
    event.preventDefault();
    const zone = event.target.closest("[data-drop-key]");
    if (!zone || zone.classList.contains("is-closed")) {
      if (activeDrop) setActiveDrop("");
      return;
    }
    const key = zone.dataset.dropKey || "";
    if (activeDrop !== key) setActiveDrop(key);
  }

  const preview = {
    groups: groups.map((group, groupIndex) => ({
      window: `window${groupIndex + 1}`,
      nodes: group.nodes.map((node, index) => serializePreviewNode(node, taskMap, index)),
    })),
  };

  if (locked) {
    return (
      <div className="blocks-layout is-locked-auto auto-locked-layout">
        <div className="auto-locked-view">
          <div className="auto-locked-groups">
            {Array.from({ length: Math.max(10, groups.length) }, (_, index) => {
              const group = groups[index];
              return (
                <article key={group?.id || `empty-${index}`} className={"auto-locked-window" + (group ? "" : " is-empty")}>
                  <h3>window{index + 1}</h3>
                  {group ? (
                    <ul>
                      {group.nodes.map((node) => (
                        <li key={node.id}>
                          {isTriggerNode(node)
                            ? triggerSummary(node)
                            : taskMap.get(node.taskId)?.name || "Task ถูกลบแล้ว"}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="section-help">ว่าง</p>
                  )}
                </article>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className={"blocks-layout" + (dragging ? " is-dragging" : "")}
      onDragStart={() => {
        if (!locked) setDragging(true);
      }}
      onDragEnd={() => {
        setDragging(false);
        setDragKind("");
        setActiveDrop("");
      }}
    >
      <aside className="toolbox">
        <div className="cat-title">Trigger</div>
        <div className="toolbox-order">ต่อได้ลำดับแรกของแต่ละแผง · แผงละ 1 โหนด</div>
        <div
          className="toolbox-item kind-io"
          draggable
          title="ลากไปวางเป็นลำดับแรก"
          onDragStart={(event) => {
            setDragKind("trigger");
            event.dataTransfer.setData("text/plain", "trigger-node");
            event.dataTransfer.effectAllowed = "copy";
          }}
        >
          <strong>Trigger</strong>
          <span>IO trigger หรือ Button trigger</span>
        </div>
        <div className="cat-title">Task cards</div>
        <div className="toolbox-order">ลากการ์ดจาก Semi auto ไปวางบน canvas</div>
        {tasks.length === 0 ? (
          <p className="section-help">ยังไม่มี Task card — สร้างที่แถบ Semi auto ก่อน</p>
        ) : (
          tasks.map((task) => (
            <article
              key={task.id}
              className="auto-tool-card"
              draggable
              title="ลากไปวางบน canvas"
              onDragStart={(event) => {
                setDragKind("task");
                event.dataTransfer.setData("text/plain", `task-node:${task.id}`);
                event.dataTransfer.effectAllowed = "copy";
              }}
            >
              <h3>{task.name}</h3>
              <div className="meta">{countBlocks(task.blocks)} บล็อก</div>
            </article>
          ))
        )}
      </aside>

      <section
        className={"workspace canvas-viewport" + (panning ? " is-panning" : "") + (dragging ? " is-dragging" : "")}
        ref={viewportRef}
        onDragOver={onDragOver}
        onDrop={applyDrop}
        onClick={(event) => {
          if (locked) return;
          const id = event.target.closest("[data-remove]")?.dataset.remove;
          if (!id) return;
          onChange(
            groups
              .map((group) => ({ ...group, nodes: group.nodes.filter((item) => item.id !== id) }))
              .filter((group) => group.nodes.length)
          );
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onAuxClick={(event) => event.preventDefault()}
      >
        <div className="canvas-controls">
          <button className="btn btn-ghost canvas-btn" type="button" onClick={() => zoomBy(-ZOOM_STEP)}>
            −
          </button>
          <button
            className="btn btn-ghost canvas-btn zoom-label"
            type="button"
            onClick={() => {
              setZoom(1);
              setPan({ x: 0, y: 0 });
            }}
          >
            {Math.round(zoom * 100)}%
          </button>
          <button className="btn btn-ghost canvas-btn" type="button" onClick={() => zoomBy(ZOOM_STEP)}>
            +
          </button>
        </div>
        <div className="canvas-hint">เลื่อน: ลากพื้นว่าง · ซูม: ลูกกลิ้ง · window ใหม่: วางที่ช่องข้างคอลัมน์</div>
        <div
          className="canvas-surface"
          style={{
            transform:
              zoom === 1
                ? `translate(${Math.round(pan.x)}px, ${Math.round(pan.y)}px)`
                : `translate(${Math.round(pan.x)}px, ${Math.round(pan.y)}px) scale(${zoom})`,
            transformOrigin: "0 0",
          }}
        >
          <div className="stack canvas-world auto-canvas-world">
            {groups.length === 0 ? (
              <DropZone
                variant="empty"
                newGroup
                dragKind={dragKind}
                active={activeDrop === "new::end"}
                label="ลาก Trigger หรือ Task card มาวางเพื่อเริ่ม window1"
              />
            ) : (
              <div className="auto-groups">
                {groups.map((group, groupIndex) => {
                  const hasTrigger = group.nodes.some(isTriggerNode);
                  return (
                    <div className="auto-group-col" key={group.id}>
                      <DropZone
                        variant="empty"
                        newGroup
                        groupId={group.id}
                        dragKind={dragKind}
                        className="auto-col-drop"
                        active={activeDrop === `new:${group.id}:end`}
                        label="window ใหม่"
                      />
                      <div className="nest-panel under-main auto-seq-panel">
                        <div className="nest-title">window{groupIndex + 1}</div>
                        {group.nodes.map((node, nodeIndex) => {
                          const trigger = isTriggerNode(node);
                          const task = trigger ? null : taskMap.get(node.taskId);
                          const firstAccept = nodeIndex === 0 ? (hasTrigger ? "trigger" : "both") : "task";
                          return (
                            <div key={node.id}>
                              <DropZone
                                groupId={group.id}
                                beforeId={node.id}
                                accept={firstAccept}
                                dragKind={dragKind}
                                active={activeDrop === `g:${group.id}:${node.id}`}
                              />
                              <div
                                className={"workspace-block auto-task-node" + (trigger ? " auto-trigger-node" : "")}
                                draggable={!locked && !trigger}
                                onDragStart={(event) => startMoveDrag(event, node)}
                              >
                                {trigger ? (
                                  <TriggerCanvasCard
                                    node={node}
                                    buttons={buttons}
                                    locked={locked}
                                    onPatch={(patch) => patchNode(node.id, patch)}
                                    onMoveDrag={() => setDragKind("trigger")}
                                  />
                                ) : (
                                  <article className={"auto-canvas-card" + (task ? "" : " is-missing")}>
                                    <div className="auto-canvas-top">
                                      <h3>{task?.name || "Task ถูกลบแล้ว"}</h3>
                                      {locked ? null : (
                                        <button className="block-remove" type="button" data-remove={node.id} aria-label="ลบ">
                                          ×
                                        </button>
                                      )}
                                    </div>
                                    <p className="auto-task-meta">
                                      {task ? `${countBlocks(task.blocks)} บล็อก` : "ไม่มีข้อมูลจาก Semi auto"}
                                    </p>
                                  </article>
                                )}
                              </div>
                            </div>
                          );
                        })}
                        <DropZone
                          groupId={group.id}
                          accept="task"
                          dragKind={dragKind}
                          active={activeDrop === `g:${group.id}:end`}
                        />
                      </div>
                    </div>
                  );
                })}
                <DropZone
                  variant="empty"
                  newGroup
                  dragKind={dragKind}
                  className="auto-col-drop"
                  active={activeDrop === "new::end"}
                  label="window ใหม่"
                />
              </div>
            )}
          </div>
        </div>
      </section>

      <aside className="preview-panel">
        <div className="section-title">ลำดับที่วาง</div>
        <p className="section-help">แต่ละ window คือ 1 คอลัมน์ · Trigger ได้แค่โหนดแรก</p>
        <pre className="code-preview">{JSON.stringify(preview, null, 2)}</pre>
      </aside>
    </div>
  );
}
