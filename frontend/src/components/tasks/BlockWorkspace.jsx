import { useCallback, useEffect, useRef, useState } from "react";
import { BLOCK_KINDS, canAttach, isIoHolder } from "@aitech/shared";
import { BlockView } from "./blocks.jsx";
import { createBlock, insertBefore, taskHasKind, toGroupedJson } from "./blockModel.js";
import { usePrefs } from "@/hooks/usePrefs.js";

function isFormControl(target) {
  return Boolean(target?.closest?.("input, select, textarea, button, label"));
}

function startMoveDrag(event, id) {
  if (isFormControl(event.target)) {
    event.preventDefault();
    return;
  }
  event.dataTransfer.setData("text/plain", `move:${id}`);
  event.dataTransfer.effectAllowed = "move";
}

const MIN_ZOOM = 0.4;
const MAX_ZOOM = 2.5;
const ZOOM_STEP = 0.1;

function DropZone({ parentKind, parentId, beforeId, label, active, variant = "insert" }) {
  return (
    <div
      className={
        "drop-zone" +
        (active ? " active" : "") +
        (variant === "insert" ? " drop-slot" : " drop-empty")
      }
      data-drop-parent={parentKind}
      data-drop-id={parentId}
      data-drop-before={beforeId || ""}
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

function findAndRemove(blocks, id) {
  for (let i = 0; i < blocks.length; i += 1) {
    const main = blocks[i];
    if (main.id === id) {
      const copy = [...blocks];
      const [removed] = copy.splice(i, 1);
      return { blocks: copy, removed };
    }

    const children = main.children || [];
    for (let c = 0; c < children.length; c += 1) {
      if (children[c].id === id) {
        const nextChildren = [...children];
        const [removed] = nextChildren.splice(c, 1);
        const copy = [...blocks];
        copy[i] = { ...main, children: nextChildren };
        return { blocks: copy, removed };
      }

      if (isIoHolder(children[c].kind)) {
        const nested = children[c].children || [];
        for (let n = 0; n < nested.length; n += 1) {
          if (nested[n].id === id) {
            const nextNested = [...nested];
            const [removed] = nextNested.splice(n, 1);
            const nextChildren = [...children];
            nextChildren[c] = { ...children[c], children: nextNested };
            const copy = [...blocks];
            copy[i] = { ...main, children: nextChildren };
            return { blocks: copy, removed };
          }
        }
        continue;
      }

      if (children[c].kind !== "task") continue;
      const steps = children[c].steps || [];
      for (let s = 0; s < steps.length; s += 1) {
        if (steps[s].id === id) {
          const nextSteps = [...steps];
          const [removed] = nextSteps.splice(s, 1);
          const nextChildren = [...children];
          nextChildren[c] = { ...children[c], steps: nextSteps };
          const copy = [...blocks];
          copy[i] = { ...main, children: nextChildren };
          return { blocks: copy, removed };
        }
      }
    }
  }
  return null;
}

function attachChild(blocks, parentKind, parentId, child, beforeId) {
  if (parentKind === "root") {
    if (child.kind !== "main") return null;
    if (blocks.some((block) => block.kind === "main")) return null;
    return [...blocks, { ...child, children: child.children || [] }];
  }

  if (parentKind === "main") {
    if (!canAttach("main", child.kind)) return null;
    const prepared = child.kind === "task"
      ? { ...child, steps: child.steps || [] }
      : isIoHolder(child.kind)
        ? { ...child, children: child.children || [] }
        : child;
    return blocks.map((main) => {
      if (main.id !== parentId) return main;
      const list = (main.children || []).filter((item) => item.id !== prepared.id);
      return { ...main, children: insertBefore(list, prepared, beforeId || undefined) };
    });
  }

  if (isIoHolder(parentKind)) {
    if (child.kind !== "io") return null;
    return blocks.map((main) => ({
      ...main,
      children: (main.children || []).map((item) => {
        if (item.id !== parentId || item.kind !== parentKind) return item;
        const list = (item.children || []).filter((entry) => entry.id !== child.id);
        return { ...item, children: insertBefore(list, child, beforeId || undefined) };
      }),
    }));
  }

  if (parentKind === "task") {
    if (!canAttach("task", child.kind)) return null;
    let rejected = null;
    const next = blocks.map((main) => ({
      ...main,
      children: (main.children || []).map((item) => {
        if (item.id !== parentId || item.kind !== "task") return item;
        const others = (item.steps || []).filter((step) => step.id !== child.id);
        if (others.some((step) => step.kind === child.kind)) {
          rejected = child.kind;
          return item;
        }
        return { ...item, steps: insertBefore(others, child, beforeId || undefined) };
      }),
    }));
    if (rejected) return { error: rejected };
    return next;
  }

  return null;
}

function clampZoom(value) {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(value * 100) / 100));
}

export function BlockWorkspace({ blocks, onChange }) {
  const { t } = usePrefs();
  const [hint, setHint] = useState("");
  const [activeDrop, setActiveDrop] = useState("");
  const [dragging, setDragging] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [panning, setPanning] = useState(false);
  const viewportRef = useRef(null);
  const panRef = useRef({ active: false, startX: 0, startY: 0, originX: 0, originY: 0 });

  function resolveDropTarget(event) {
    const zone = event.target.closest("[data-drop-parent]");
    if (zone) {
      return {
        parentKind: zone.dataset.dropParent,
        parentId: zone.dataset.dropId || "root",
        beforeId: zone.dataset.dropBefore || "",
      };
    }
    return null;
  }

  function parsePayload(data) {
    if (data.startsWith("kind:")) return { mode: "create", kind: data.slice(5) };
    if (data.startsWith("move:")) return { mode: "move", id: data.slice(5) };
    return null;
  }

  function applyDrop(event) {
    event.preventDefault();
    setActiveDrop("");
    setDragging(false);
    const target = resolveDropTarget(event);
    const payload = parsePayload(event.dataTransfer.getData("text/plain"));
    if (!target || !payload) return;

    let child = null;
    let nextBlocks = blocks;

    if (payload.mode === "create") {
      if (!canAttach(target.parentKind === "root" ? "root" : target.parentKind, payload.kind)) {
        setHint(dropRuleMessage(target.parentKind, payload.kind));
        return;
      }
      if (target.parentKind === "root" && payload.kind === "main" && blocks.some((b) => b.kind === "main")) {
        setHint("มี Main อยู่แล้ว — วาง Task / Set / Wait ใต้ Main");
        return;
      }
      child = createBlock(payload.kind);
    } else {
      // Don't drop onto itself
      if (target.beforeId === payload.id) return;
      const removed = findAndRemove(blocks, payload.id);
      if (!removed) return;
      nextBlocks = removed.blocks;
      child = removed.removed;
      if (!canAttach(target.parentKind === "root" ? "root" : target.parentKind, child.kind)) {
        setHint(dropRuleMessage(target.parentKind, child.kind));
        return;
      }
    }

    const attached = attachChild(nextBlocks, target.parentKind, target.parentId, child, target.beforeId);
    if (attached?.error) {
      setHint(
        attached.error === "type"
          ? "Task นี้มี Type อยู่แล้ว — ใส่ได้เพียง 1 ช่อง"
          : "Task นี้มี Type อยู่แล้ว — ใส่ได้เพียง 1 ช่อง"
      );
      return;
    }
    if (!attached) {
      setHint(dropRuleMessage(target.parentKind, child.kind));
      return;
    }
    setHint("");
    onChange(attached);
  }

  function updateAt(id, next) {
    onChange(
      blocks.map((main) => {
        if (main.id === id) return next;
        return {
          ...main,
          children: (main.children || []).map((child) => {
            if (child.id === id) return next;
            if (child.kind === "task") {
              return {
                ...child,
                steps: (child.steps || []).map((step) => (step.id === id ? next : step)),
              };
            }
            if (isIoHolder(child.kind)) {
              return {
                ...child,
                children: (child.children || []).map((io) => (io.id === id ? next : io)),
              };
            }
            return child;
          }),
        };
      })
    );
  }

  function removeAt(id) {
    const result = findAndRemove(blocks, id);
    if (result) onChange(result.blocks);
  }

  function onClick(event) {
    const id = event.target.closest("[data-remove]")?.dataset.remove;
    if (id) removeAt(id);
  }

  const viewRef = useRef({ zoom: 1, pan: { x: 0, y: 0 } });
  viewRef.current = { zoom, pan };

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
    setPan({
      x: mx - worldX * nextZoom,
      y: my - worldY * nextZoom,
    });
    setZoom(nextZoom);
  }, []);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return undefined;

    function onWheel(event) {
      event.preventDefault();
      const { zoom: currentZoom } = viewRef.current;
      const delta = event.deltaY > 0 ? -ZOOM_STEP : ZOOM_STEP;
      const next = clampZoom(currentZoom + delta);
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
      event.target.classList?.contains("canvas-world");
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
    const dx = event.clientX - panRef.current.startX;
    const dy = event.clientY - panRef.current.startY;
    setPan({
      x: panRef.current.originX + dx,
      y: panRef.current.originY + dy,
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

  function resetView() {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }

  function onWorkspaceDragOver(event) {
    event.preventDefault();
    const zone = event.target.closest("[data-drop-parent]");
    if (!zone) {
      if (activeDrop) setActiveDrop("");
      return;
    }
    const key = `${zone.dataset.dropParent}:${zone.dataset.dropId}:${zone.dataset.dropBefore || "end"}`;
    if (activeDrop !== key) setActiveDrop(key);
  }

  const grouped = toGroupedJson(blocks);
  const main = blocks.find((block) => block.kind === "main") || null;
  const children = main?.children || [];

  function dropActive(parentKind, parentId, beforeId = "") {
    return activeDrop === `${parentKind}:${parentId}:${beforeId || "end"}`;
  }

  return (
    <div
      className={"blocks-layout" + (dragging ? " is-dragging" : "")}
      onDragStart={() => setDragging(true)}
      onDragEnd={() => {
        setDragging(false);
        setActiveDrop("");
      }}
    >
      <aside className="toolbox">
        <div className="cat-title">Toolbox</div>
        <div className="toolbox-order">{t("block.toolboxHint")}</div>
        {BLOCK_KINDS.map((item) => (
          <div
            key={item.kind}
            className={`toolbox-item kind-${item.kind}`}
            draggable
            onDragStart={(event) => {
              event.dataTransfer.setData("text/plain", `kind:${item.kind}`);
              event.dataTransfer.effectAllowed = "copy";
            }}
          >
            <strong>{item.label}</strong>
            <span>{t(`block.hint.${item.kind}`)}</span>
          </div>
        ))}
      </aside>

      <section
        className={"workspace canvas-viewport" + (panning ? " is-panning" : "") + (dragging ? " is-dragging" : "")}
        ref={viewportRef}
        onDragOver={onWorkspaceDragOver}
        onDrop={applyDrop}
        onClick={onClick}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onAuxClick={(event) => event.preventDefault()}
      >
        <div className="canvas-controls">
          <button className="btn btn-ghost canvas-btn" type="button" onClick={() => zoomBy(-ZOOM_STEP)} title={t("block.zoomOut")}>
            −
          </button>
          <button className="btn btn-ghost canvas-btn zoom-label" type="button" onClick={resetView} title={t("block.zoomReset")}>
            {Math.round(zoom * 100)}%
          </button>
          <button className="btn btn-ghost canvas-btn" type="button" onClick={() => zoomBy(ZOOM_STEP)} title={t("block.zoomIn")}>
            +
          </button>
        </div>
        <div className="canvas-hint">{t("block.canvasHint")}</div>

        <div
          className="canvas-surface"
          style={{
            transform: zoom === 1
              ? `translate(${Math.round(pan.x)}px, ${Math.round(pan.y)}px)`
              : `translate(${Math.round(pan.x)}px, ${Math.round(pan.y)}px) scale(${zoom})`,
            transformOrigin: "0 0",
          }}
        >
          <div className="stack canvas-world">
            {!main ? (
              <DropZone
                parentKind="root"
                parentId="root"
                variant="empty"
                label={t("block.dropMain")}
                active={dropActive("root", "root")}
              />
            ) : (
              <div className="workspace-block" data-block={main.id}>
                <div
                  draggable
                  onDragStart={(event) => startMoveDrag(event, main.id)}
                >
                  <BlockView block={main} onChange={(next) => updateAt(main.id, next)} />
                </div>

                <div className="nest-panel under-main">
                  <div className="nest-title">{t("block.underMain")}</div>

                  {children.map((child) => (
                    <div key={child.id}>
                      <DropZone
                        parentKind="main"
                        parentId={main.id}
                        beforeId={child.id}
                        active={dropActive("main", main.id, child.id)}
                      />

                      {child.kind === "task" ? (
                        <div className={"task-group" + (child.payload?.collapsed ? " is-collapsed" : "")} data-block={child.id}>
                          <div
                            className="workspace-block"
                            draggable
                            onDragStart={(event) => startMoveDrag(event, child.id)}
                          >
                            <BlockView block={child} onChange={(next) => updateAt(child.id, next)} />
                          </div>

                          {child.payload?.collapsed ? null : (
                          <div className="nest-panel under-task">
                            <div className="nest-title">Type</div>
                            {(child.steps || []).map((step) => (
                              <div key={step.id}>
                                <DropZone
                                  parentKind="task"
                                  parentId={child.id}
                                  beforeId={step.id}
                                  active={dropActive("task", child.id, step.id)}
                                />
                                <div
                                  className="workspace-block step-block"
                                  data-block={step.id}
                                  draggable
                                  onDragStart={(event) => startMoveDrag(event, step.id)}
                                >
                                  <BlockView block={step} onChange={(next) => updateAt(step.id, next)} />
                                </div>
                              </div>
                            ))}
                            {!(taskHasKind(child, "type")) ? (
                              <DropZone
                                parentKind="task"
                                parentId={child.id}
                                active={dropActive("task", child.id)}
                              />
                            ) : null}
                          </div>
                          )}
                        </div>
                      ) : isIoHolder(child.kind) ? (
                        <div className={"task-group" + (child.payload?.collapsed ? " is-collapsed" : "")} data-block={child.id}>
                          <div
                            className="workspace-block"
                            draggable
                            onDragStart={(event) => startMoveDrag(event, child.id)}
                          >
                            <BlockView block={child} onChange={(next) => updateAt(child.id, next)} />
                          </div>

                          {child.payload?.collapsed ? null : (
                          <div className={`nest-panel under-${child.kind}`}>
                            <div className="nest-title">IOT IO</div>
                            {(child.children || []).map((io) => (
                              <div key={io.id}>
                                <DropZone
                                  parentKind={child.kind}
                                  parentId={child.id}
                                  beforeId={io.id}
                                  active={dropActive(child.kind, child.id, io.id)}
                                />
                                <div
                                  className="workspace-block step-block"
                                  data-block={io.id}
                                  draggable
                                  onDragStart={(event) => startMoveDrag(event, io.id)}
                                >
                                  <BlockView block={io} onChange={(next) => updateAt(io.id, next)} />
                                </div>
                              </div>
                            ))}
                            <DropZone
                              parentKind={child.kind}
                              parentId={child.id}
                              active={dropActive(child.kind, child.id)}
                            />
                          </div>
                          )}
                        </div>
                      ) : (
                        <div
                          className={"workspace-block" + (child.kind === "count" ? "" : " io-under-main")}
                          data-block={child.id}
                          draggable
                          onDragStart={(event) => startMoveDrag(event, child.id)}
                        >
                          <BlockView block={child} onChange={(next) => updateAt(child.id, next)} />
                        </div>
                      )}
                    </div>
                  ))}

                  <DropZone
                    parentKind="main"
                    parentId={main.id}
                    active={dropActive("main", main.id)}
                  />
                </div>
              </div>
            )}
            {hint ? <p className="drop-hint">{hint}</p> : null}
          </div>
        </div>
      </section>

      <aside className="preview-panel">
        <div className="section-title">{t("block.jsonTitle")}</div>
        <p className="section-help">{t("block.jsonHelp")}</p>
        <pre className="code-preview">{JSON.stringify(grouped, null, 2)}</pre>
        <div className="legend">
          <div>
            <i style={{ background: "var(--accent)" }} />
            Main
          </div>
          <div>
            <i style={{ background: "var(--focus)" }} />
            Task · Set · Wait · Count
          </div>
          <div>
            <i style={{ background: "#64748b" }} />
            Type · IO
          </div>
        </div>
      </aside>
    </div>
  );
}

function dropRuleMessage(parentKind, childKind) {
  if (parentKind === "root" && childKind !== "main") return "พื้นที่หลักรับได้เฉพาะ Main";
  if (parentKind === "main") {
    if (childKind === "io") return "IOT IO ต่อได้เฉพาะใต้ Set หรือ Wait";
    return "Main รับได้เฉพาะ Task, Set, Wait และ Count";
  }
  if (parentKind === "task") {
    if (childKind === "io") return "IOT IO ต่อได้เฉพาะใต้ Set หรือ Wait";
    return "Task รับได้เฉพาะ Type (สูงสุด 1)";
  }
  if (isIoHolder(parentKind)) {
    return `${parentKind === "set" ? "Set" : "Wait"} รับได้เฉพาะ IOT IO`;
  }
  if (childKind === "io") return "IOT IO ต่อได้เฉพาะใต้ Set หรือ Wait";
  if (childKind === "count") return "Count ต่อได้เฉพาะใต้ Main";
  if (isIoHolder(childKind)) return `${childKind === "set" ? "Set" : "Wait"} ต่อได้เฉพาะใต้ Main`;
  return "ตำแหน่งวางไม่ถูกต้องตามกฎการต่อบล็อก";
}
