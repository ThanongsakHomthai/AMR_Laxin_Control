import { useCallback, useEffect, useRef, useState } from "react";
import { BLOCK_KINDS, canAttach, isIoHolder } from "@aitech/shared";
import { BlockView } from "./blocks.jsx";
import { createBlock, cloneBlockWithNewIds, insertBefore, taskHasKind, toGroupedJson } from "./blockModel.js";
import { usePrefs } from "@/hooks/usePrefs.js";
import { CanvasControls } from "@/components/CanvasControls.jsx";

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
        (variant === "insert" ? " drop-slot" : variant === "side" ? " drop-side" : " drop-empty")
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

function mapNode(node, fn) {
  const replaced = fn(node);
  if (replaced) return replaced;
  let next = node;
  let changed = false;
  if (Array.isArray(node.children)) {
    const children = node.children.map((child) => mapNode(child, fn));
    if (children.some((child, index) => child !== node.children[index])) {
      next = { ...next, children };
      changed = true;
    }
  }
  if (node.kind === "task" && Array.isArray(node.steps)) {
    const steps = node.steps.map((step) => fn(step) || step);
    if (steps.some((step, index) => step !== node.steps[index])) {
      next = { ...next, steps };
      changed = true;
    }
  }
  if (node.kind === "wait" && Array.isArray(node.conditions)) {
    const conditions = node.conditions.map((condition) => mapNode(condition, fn));
    if (conditions.some((condition, index) => condition !== node.conditions[index])) {
      next = { ...next, conditions };
      changed = true;
    }
  }
  if (node.kind === "condition" && node.wait) {
    const wait = mapNode(node.wait, fn);
    if (wait !== node.wait) {
      next = { ...next, wait };
      changed = true;
    }
  }
  return changed ? next : node;
}

function visitNodes(blocks, visit) {
  function walk(node) {
    if (!node) return;
    visit(node);
    (node.children || []).forEach(walk);
    (node.steps || []).forEach(walk);
    (node.conditions || []).forEach(walk);
    if (node.wait) walk(node.wait);
  }
  (blocks || []).forEach(walk);
}

function findNode(blocks, predicate) {
  let found = null;
  visitNodes(blocks, (node) => {
    if (!found && predicate(node)) found = node;
  });
  return found;
}

function collectNodes(blocks, predicate) {
  const list = [];
  visitNodes(blocks, (node) => {
    if (predicate(node)) list.push(node);
  });
  return list;
}

function nodeContains(node, id) {
  if (!node || !id) return false;
  let found = false;
  function walk(current) {
    if (!current || found) return;
    if (current.id === id) {
      found = true;
      return;
    }
    (current.children || []).forEach(walk);
    (current.steps || []).forEach(walk);
    (current.conditions || []).forEach(walk);
    if (current.wait) walk(current.wait);
  }
  (node.children || []).forEach(walk);
  (node.steps || []).forEach(walk);
  (node.conditions || []).forEach(walk);
  if (node.wait) walk(node.wait);
  return found;
}

function findAndRemove(blocks, id) {
  let removed = null;
  function strip(node) {
    if (!node) return null;
    if (node.id === id) {
      removed = node;
      return null;
    }
    let next = node;
    let changed = false;
    if (Array.isArray(node.children)) {
      const children = node.children.map(strip).filter(Boolean);
      if (children.length !== node.children.length || children.some((child, index) => child !== node.children[index])) {
        next = { ...next, children };
        changed = true;
      }
    }
    if (node.kind === "task" && Array.isArray(node.steps)) {
      const steps = node.steps.map(strip).filter(Boolean);
      if (steps.length !== node.steps.length || steps.some((step, index) => step !== node.steps[index])) {
        next = { ...next, steps };
        changed = true;
      }
    }
    if (node.kind === "wait" && Array.isArray(node.conditions)) {
      const conditions = node.conditions.map(strip).filter(Boolean);
      if (
        conditions.length !== node.conditions.length ||
        conditions.some((condition, index) => condition !== node.conditions[index])
      ) {
        next = { ...next, conditions };
        changed = true;
      }
    }
    if (node.kind === "condition" && node.wait) {
      const wait = strip(node.wait);
      if (wait !== node.wait) {
        next = { ...next, wait };
        changed = true;
      }
    }
    return changed ? next : node;
  }
  const nextBlocks = [];
  for (const block of blocks) {
    const kept = strip(block);
    if (kept) nextBlocks.push(kept);
  }
  if (!removed) return null;
  return { blocks: nextBlocks, removed };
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

  if (parentKind === "wait-body") {
    if (child.kind === "condition") return attachChild(blocks, "wait-condition", parentId, child, beforeId);
    if (child.kind === "io" || child.kind === "wordlamp") return attachChild(blocks, "wait", parentId, child, beforeId);
    return null;
  }

  if (parentKind === "wait-seq") {
    if (child.kind === "condition") return attachChild(blocks, "wait-condition", parentId, child, beforeId);
    if (!["task", "set", "wait", "count", "io", "wordlamp"].includes(child.kind)) return null;
    let placed = false;
    const prepared = child.kind === "task"
      ? { ...child, steps: child.steps || [] }
      : child.kind === "wait"
        ? { ...child, children: child.children || [], conditions: child.conditions || [] }
        : isIoHolder(child.kind)
          ? { ...child, children: child.children || [] }
          : child;
    const next = blocks.map((main) =>
      mapNode(main, (node) => {
        if (node.id !== parentId || node.kind !== "wait") return null;
        placed = true;
        const list = (node.children || []).filter((entry) => entry.id !== prepared.id);
        return { ...node, children: insertBefore(list, prepared, beforeId || undefined) };
      })
    );
    return placed ? next : null;
  }

  if (parentKind === "wait-condition") {
    if (child.kind !== "condition") return null;
    let placed = false;
    const prepared = { ...child, wait: child.wait || null };
    const next = blocks.map((main) =>
      mapNode(main, (node) => {
        if (node.id !== parentId || node.kind !== "wait") return null;
        placed = true;
        const list = (node.conditions || []).filter((entry) => entry.id !== prepared.id);
        return { ...node, conditions: insertBefore(list, prepared, beforeId || undefined) };
      })
    );
    return placed ? next : null;
  }

  if (parentKind === "condition") {
    if (child.kind !== "wait") return null;
    let rejected = null;
    let placed = false;
    const prepared = {
      ...child,
      children: child.children || [],
      conditions: child.conditions || [],
    };
    const next = blocks.map((main) =>
      mapNode(main, (node) => {
        if (node.id !== parentId || node.kind !== "condition") return null;
        placed = true;
        if (node.wait && node.wait.id !== prepared.id) {
          rejected = "waitTaken";
          return node;
        }
        return { ...node, wait: prepared };
      })
    );
    if (rejected) return { error: rejected };
    return placed ? next : null;
  }

  if (isIoHolder(parentKind)) {
    if (child.kind !== "io" && child.kind !== "wordlamp") return null;
    let placed = false;
    const next = blocks.map((main) =>
      mapNode(main, (node) => {
        if (node.id !== parentId || node.kind !== parentKind) return null;
        placed = true;
        const list = (node.children || []).filter((entry) => entry.id !== child.id);
        return { ...node, children: insertBefore(list, child, beforeId || undefined) };
      })
    );
    return placed ? next : null;
  }

  if (parentKind === "task") {
    if (!canAttach("task", child.kind)) return null;
    let rejected = null;
    let placed = false;
    const next = blocks.map((main) =>
      mapNode(main, (node) => {
        if (node.id !== parentId || node.kind !== "task") return null;
        placed = true;
        const others = (node.steps || []).filter((step) => step.id !== child.id);
        if (others.some((step) => step.kind === child.kind)) {
          rejected = child.kind;
          return node;
        }
        return { ...node, steps: insertBefore(others, child, beforeId || undefined) };
      })
    );
    if (rejected) return { error: rejected };
    return placed ? next : null;
  }

  return null;
}

function FlowChild({ child, blockClass, onSelect, onUpdate, dropActive, t }) {
  if (child.kind === "wait") {
    return (
      <WaitBranch
        wait={child}
        sequence
        blockClass={blockClass}
        onSelect={onSelect}
        onUpdate={onUpdate}
        dropActive={dropActive}
        t={t}
      />
    );
  }
  if (child.kind === "task") {
    return (
      <div className={"task-group" + (child.payload?.collapsed ? " is-collapsed" : "")} data-block={child.id}>
        <div
          className={blockClass(child.id)}
          draggable
          onClick={(event) => onSelect(event, child.id)}
          onDragStart={(event) => startMoveDrag(event, child.id)}
        >
          <BlockView block={child} onChange={(next) => onUpdate(child.id, next)} />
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
                  className={blockClass(step.id, "step-block")}
                  data-block={step.id}
                  draggable
                  onClick={(event) => onSelect(event, step.id)}
                  onDragStart={(event) => startMoveDrag(event, step.id)}
                >
                  <BlockView block={step} onChange={(next) => onUpdate(step.id, next)} />
                </div>
              </div>
            ))}
            {!taskHasKind(child, "type") ? (
              <DropZone parentKind="task" parentId={child.id} active={dropActive("task", child.id)} />
            ) : null}
          </div>
        )}
      </div>
    );
  }
  if (child.kind === "set") {
    return (
      <div className={"task-group" + (child.payload?.collapsed ? " is-collapsed" : "")} data-block={child.id}>
        <div
          className={blockClass(child.id)}
          draggable
          onClick={(event) => onSelect(event, child.id)}
          onDragStart={(event) => startMoveDrag(event, child.id)}
        >
          <BlockView block={child} onChange={(next) => onUpdate(child.id, next)} />
        </div>
        {child.payload?.collapsed ? null : (
          <div className="nest-panel under-set">
            <div className="nest-title">{t("block.underSetWait")}</div>
            {(child.children || []).map((io) => (
              <div key={io.id}>
                <DropZone
                  parentKind="set"
                  parentId={child.id}
                  beforeId={io.id}
                  active={dropActive("set", child.id, io.id)}
                />
                <div
                  className={blockClass(io.id, "step-block")}
                  data-block={io.id}
                  draggable
                  onClick={(event) => onSelect(event, io.id)}
                  onDragStart={(event) => startMoveDrag(event, io.id)}
                >
                  <BlockView block={io} onChange={(next) => onUpdate(io.id, next)} />
                </div>
              </div>
            ))}
            <DropZone parentKind="set" parentId={child.id} active={dropActive("set", child.id)} />
          </div>
        )}
      </div>
    );
  }
  return (
    <div
      className={blockClass(child.id, "step-block")}
      data-block={child.id}
      draggable
      onClick={(event) => onSelect(event, child.id)}
      onDragStart={(event) => startMoveDrag(event, child.id)}
    >
      <BlockView block={child} onChange={(next) => onUpdate(child.id, next)} />
    </div>
  );
}

function WaitBranch({ wait, sequence = false, blockClass, onSelect, onUpdate, dropActive, t }) {
  const collapsed = Boolean(wait.payload?.collapsed);
  const conditions = wait.conditions || [];
  const nestKind = sequence ? "wait-seq" : "wait";
  const nested = sequence
    ? wait.children || []
    : (wait.children || []).filter((child) => child.kind === "io" || child.kind === "wordlamp");
  return (
    <div className={"wait-branch" + (collapsed ? " is-collapsed" : "")} data-block={wait.id}>
      <div
        className={"wait-col" + (dropActive(sequence ? "wait-seq" : "wait-body", wait.id) ? " is-drop-target" : "")}
        data-drop-parent={sequence ? "wait-seq" : "wait-body"}
        data-drop-id={wait.id}
      >
      <div
        className={blockClass(wait.id)}
        draggable
        onClick={(event) => onSelect(event, wait.id)}
        onDragStart={(event) => startMoveDrag(event, wait.id)}
      >
        <BlockView block={wait} onChange={(next) => onUpdate(wait.id, next)} />
      </div>
      {collapsed ? null : (
        <div className="nest-panel under-wait">
          <div className="nest-title">{sequence ? t("block.underBranch") : t("block.underSetWait")}</div>
          {nested.map((child) => (
            <div key={child.id}>
              <DropZone
                parentKind={nestKind}
                parentId={wait.id}
                beforeId={child.id}
                active={dropActive(nestKind, wait.id, child.id)}
              />
              <FlowChild
                child={child}
                blockClass={blockClass}
                onSelect={onSelect}
                onUpdate={onUpdate}
                dropActive={dropActive}
                t={t}
              />
            </div>
          ))}
          <DropZone parentKind={nestKind} parentId={wait.id} active={dropActive(nestKind, wait.id)} />
        </div>
      )}
      </div>
      {collapsed ? null : (
        <div className="wait-branch-rail">
          {conditions.map((condition) => (
            <div className="condition-arm" key={condition.id}>
              <div
                className={blockClass(condition.id, "condition-card")}
                data-block={condition.id}
                draggable
                onClick={(event) => onSelect(event, condition.id)}
                onDragStart={(event) => startMoveDrag(event, condition.id)}
              >
                <BlockView block={condition} onChange={(next) => onUpdate(condition.id, next)} />
              </div>
              <div className="condition-wait-slot">
                {condition.wait ? (
                  <WaitBranch
                    wait={condition.wait}
                    sequence
                    blockClass={blockClass}
                    onSelect={onSelect}
                    onUpdate={onUpdate}
                    dropActive={dropActive}
                    t={t}
                  />
                ) : (
                  <DropZone
                    parentKind="condition"
                    parentId={condition.id}
                    variant="side"
                    label={t("block.dropWait")}
                    active={dropActive("condition", condition.id)}
                  />
                )}
              </div>
            </div>
          ))}
          <DropZone
            parentKind="wait-condition"
            parentId={wait.id}
            variant="side"
            label={t("block.dropCondition")}
            active={dropActive("wait-condition", wait.id)}
          />
        </div>
      )}
    </div>
  );
}

function clampZoom(value) {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(value * 100) / 100));
}

export function BlockWorkspace({ blocks, onChange }) {
  const { t } = usePrefs();
  const [hint, setHint] = useState("");
  const [activeDrop, setActiveDrop] = useState("");
  const [dragging, setDragging] = useState(false);
  const [selectedId, setSelectedId] = useState("");
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [panning, setPanning] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const viewportRef = useRef(null);
  const panRef = useRef({ active: false, startX: 0, startY: 0, originX: 0, originY: 0 });
  const clipboardRef = useRef(null);
  const blocksRef = useRef(blocks);
  const selectedIdRef = useRef(selectedId);
  blocksRef.current = blocks;
  selectedIdRef.current = selectedId;

  useEffect(() => {
    function onKey(event) {
      if (event.target?.closest?.("input, textarea, select")) return;
      const mod = event.ctrlKey || event.metaKey;
      const id = selectedIdRef.current;
      const list = blocksRef.current;
      if (mod && String(event.key).toLowerCase() === "c") {
        if (!id) return;
        event.preventDefault();
        const found = findAndRemove(structuredClone(list), id);
        if (found?.removed) clipboardRef.current = found.removed;
        return;
      }
      if (mod && String(event.key).toLowerCase() === "x") {
        if (!id) return;
        event.preventDefault();
        const found = findAndRemove(list, id);
        if (!found) return;
        clipboardRef.current = found.removed;
        onChange(found.blocks);
        setSelectedId("");
        return;
      }
      if (mod && String(event.key).toLowerCase() === "v") {
        if (!clipboardRef.current) return;
        event.preventDefault();
        const clone = cloneBlockWithNewIds(clipboardRef.current);
        if (!clone || clone.kind === "main") {
          setHint(clone?.kind === "main" ? t("block.pasteMain") : t("block.pasteFail"));
          return;
        }
        const main = list.find((item) => item.kind === "main");
        if (!main) {
          setHint(t("block.needMain"));
          return;
        }
        if (clone.kind === "type" || clone.kind === "position") {
          const tasks = (main.children || []).filter((item) => item.kind === "task");
          const targetTask =
            (id && tasks.find((item) => item.id === id)) ||
            tasks[tasks.length - 1] ||
            null;
          if (!targetTask) {
            setHint(t("block.needTask"));
            return;
          }
          if (clone.kind === "type" && taskHasKind(targetTask, "type")) {
            setHint(t("block.typeExists"));
            return;
          }
          const next = list.map((item) => {
            if (item.id !== main.id) return item;
            return {
              ...item,
              children: (item.children || []).map((child) =>
                child.id === targetTask.id
                  ? { ...child, steps: [...(child.steps || []), clone] }
                  : child
              ),
            };
          });
          onChange(next);
          setSelectedId(clone.id);
          return;
        }
        if (clone.kind === "io" || clone.kind === "wordlamp") {
          const holders = collectNodes(list, (item) => isIoHolder(item.kind));
          const targetHolder =
            (id && holders.find((item) => item.id === id)) ||
            holders[holders.length - 1] ||
            null;
          if (!targetHolder) {
            setHint(t("block.needSetWait"));
            return;
          }
          const attached = attachChild(list, targetHolder.kind, targetHolder.id, clone, "");
          if (!attached || attached.error) {
            setHint(t("block.needSetWait"));
            return;
          }
          onChange(attached);
          setSelectedId(clone.id);
          return;
        }
        if (clone.kind === "condition") {
          const waits = collectNodes(list, (item) => item.kind === "wait");
          const selectedWait = id ? waits.find((item) => item.id === id) : null;
          const target = selectedWait || waits[waits.length - 1] || null;
          if (!target) {
            setHint(t("block.conditionOnlyWait"));
            return;
          }
          const attached = attachChild(list, "wait-condition", target.id, clone, "");
          if (!attached || attached.error) {
            setHint(t("block.conditionOnlyWait"));
            return;
          }
          onChange(attached);
          setSelectedId(clone.id);
          return;
        }
        if (clone.kind === "wait") {
          const selected = id ? findNode(list, (item) => item.id === id) : null;
          if (selected?.kind === "condition" && !selected.wait) {
            const attached = attachChild(list, "condition", selected.id, clone, "");
            if (!attached || attached.error) {
              setHint(t("block.waitTaken"));
              return;
            }
            onChange(attached);
            setSelectedId(clone.id);
            return;
          }
        }
        if (!canAttach("main", clone.kind)) {
          setHint(t("block.notUnderMain"));
          return;
        }
        const next = list.map((item) =>
          item.id === main.id
            ? { ...item, children: [...(item.children || []), clone] }
            : item
        );
        onChange(next);
        setSelectedId(clone.id);
        return;
      }
      if (event.key !== "Delete" && event.key !== "Backspace") return;
      if (!id) return;
      event.preventDefault();
      const found = findAndRemove(list, id);
      if (!found) return;
      onChange(found.blocks);
      setSelectedId("");
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onChange, t]);

  function blockClass(id, extra = "") {
    return (
      "workspace-block" +
      (selectedId === id ? " is-selected" : "") +
      (extra ? ` ${extra}` : "")
    );
  }

  function selectBlock(event, id) {
    if (isFormControl(event.target)) return;
    event.stopPropagation();
    setSelectedId(id);
  }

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
        setHint(dropRuleMessage(target.parentKind, payload.kind, t));
        return;
      }
      if (target.parentKind === "root" && payload.kind === "main" && blocks.some((b) => b.kind === "main")) {
        setHint(t("block.mainExists"));
        return;
      }
      child = createBlock(
        payload.kind,
        payload.kind === "main"
          ? { title: t("block.defaultMain") }
          : payload.kind === "task"
            ? { name: t("block.defaultTask") }
            : {}
      );
    } else {
      // Don't drop onto itself
      if (target.beforeId === payload.id) return;
      const removed = findAndRemove(blocks, payload.id);
      if (!removed) return;
      nextBlocks = removed.blocks;
      child = removed.removed;
      if (!canAttach(target.parentKind === "root" ? "root" : target.parentKind, child.kind)) {
        setHint(dropRuleMessage(target.parentKind, child.kind, t));
        return;
      }
    }

    if (child && nodeContains(child, target.parentId)) {
      setHint(t("block.noLoop"));
      return;
    }

    const attached = attachChild(nextBlocks, target.parentKind, target.parentId, child, target.beforeId);
    if (attached?.error) {
      setHint(
        attached.error === "waitTaken"
            ? t("block.waitTaken")
            : t("block.typeExistsSlot")
      );
      return;
    }
    if (!attached) {
      setHint(dropRuleMessage(target.parentKind, child.kind, t));
      return;
    }
    setHint("");
    onChange(attached);
  }

  function updateAt(id, next) {
    onChange(blocks.map((main) => mapNode(main, (node) => (node.id === id ? next : null))));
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
        <button
          type="button"
          className={"mon-cat-toggle is-tools" + (toolsOpen ? " is-open" : "")}
          aria-expanded={toolsOpen}
          onClick={() => setToolsOpen((open) => !open)}
        >
          <span className="mon-cat-label">
            <span className="mon-cat-mark" aria-hidden="true" />
            <span className="mon-cat-name">{t("block.toolbox")}</span>
            <span className="mon-cat-count">{BLOCK_KINDS.length}</span>
          </span>
          <span className="mon-cat-chevron" aria-hidden="true">▾</span>
        </button>
        {toolsOpen ? (
          <div className="mon-cat-body is-tools">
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
          </div>
        ) : null}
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
        <CanvasControls>
          <div className="canvas-zoom">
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
        </CanvasControls>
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
              <div
                className={blockClass(main.id)}
                data-block={main.id}
                onClick={(event) => selectBlock(event, main.id)}
              >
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
                            className={blockClass(child.id)}
                            draggable
                            onClick={(event) => selectBlock(event, child.id)}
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
                                  className={blockClass(step.id, "step-block")}
                                  data-block={step.id}
                                  draggable
                                  onClick={(event) => selectBlock(event, step.id)}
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
                      ) : child.kind === "wait" ? (
                        <WaitBranch
                          wait={child}
                          blockClass={blockClass}
                          onSelect={selectBlock}
                          onUpdate={updateAt}
                          dropActive={dropActive}
                          t={t}
                        />
                      ) : isIoHolder(child.kind) ? (
                        <div className={"task-group" + (child.payload?.collapsed ? " is-collapsed" : "")} data-block={child.id}>
                          <div
                            className={blockClass(child.id)}
                            draggable
                            onClick={(event) => selectBlock(event, child.id)}
                            onDragStart={(event) => startMoveDrag(event, child.id)}
                          >
                            <BlockView block={child} onChange={(next) => updateAt(child.id, next)} />
                          </div>

                          {child.payload?.collapsed ? null : (
                          <div className={`nest-panel under-${child.kind}`}>
                            <div className="nest-title">{t("block.underSetWait")}</div>
                            {(child.children || []).map((io) => (
                              <div key={io.id}>
                                <DropZone
                                  parentKind={child.kind}
                                  parentId={child.id}
                                  beforeId={io.id}
                                  active={dropActive(child.kind, child.id, io.id)}
                                />
                                <div
                                  className={blockClass(io.id, "step-block")}
                                  data-block={io.id}
                                  draggable
                                  onClick={(event) => selectBlock(event, io.id)}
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
                          className={blockClass(child.id, child.kind === "count" ? "" : "io-under-main")}
                          data-block={child.id}
                          draggable
                          onClick={(event) => selectBlock(event, child.id)}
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
        <p className="section-help ui-hint">{t("block.jsonHelp")}</p>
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
            <i style={{ background: "#a78bfa" }} />
            Condition
          </div>
          <div>
            <i style={{ background: "#64748b" }} />
            Type · IO · Word lamp
          </div>
        </div>
      </aside>
    </div>
  );
}

function dropRuleMessage(parentKind, childKind, t) {
  if (parentKind === "root" && childKind !== "main") return t("block.onlyMain");
  if (parentKind === "main") {
    if (childKind === "io" || childKind === "wordlamp") return t("block.ioOnlySetWait");
    return t("block.mainAccepts");
  }
  if (parentKind === "task") {
    if (childKind === "io" || childKind === "wordlamp") return t("block.ioOnlySetWait");
    return t("block.taskAccepts");
  }
  if (parentKind === "wait-body") return t("block.waitBodyAccepts");
  if (parentKind === "wait-seq") {
    if (childKind === "type" || childKind === "position") return t("block.taskAccepts");
    return t("block.branchAccepts");
  }
  if (parentKind === "wait-condition") return t("block.conditionOnlyWait");
  if (parentKind === "condition") return t("block.waitOnlyCondition");
  if (isIoHolder(parentKind)) {
    return t("block.holderAccepts", { name: parentKind === "set" ? "Set" : "Wait" });
  }
  if (childKind === "io" || childKind === "wordlamp") return t("block.ioOnlySetWait");
  if (childKind === "count") return t("block.countOnlyMain");
  if (isIoHolder(childKind)) return t("block.holderOnlyMain", { name: childKind === "set" ? "Set" : "Wait" });
  return t("block.badDrop");
}
