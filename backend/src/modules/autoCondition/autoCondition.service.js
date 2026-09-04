import { createJsonStore } from "../../store/jsonStore.js";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { sanitizeIoState, serializeIoBlock } from "@aitech/shared";
import { getAmrDataTaskJsonByNames, listAmrUiOperators, saveAmrOrderRunAuto } from "../../db/mysql.js";
import * as tasksService from "../tasks/tasks.service.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const store = createJsonStore(path.resolve(__dirname, "../../../data/auto-condition.json"), {
  groups: [],
});

function sanitizeTriggerType(value) {
  if (value === "io" || value === "button") return value;
  return "";
}

function sanitizeButton(item) {
  return {
    item_id: String(item?.button?.item_id || item?.button?.id || "").trim().slice(0, 64),
    name: String(item?.button?.name || "").trim().slice(0, 191),
  };
}

function sanitizeNode(item) {
  const id = String(item?.id || randomUUID());
  const kind = item?.kind === "trigger" ? "trigger" : "task";
  if (kind === "trigger") {
    const triggerType = sanitizeTriggerType(item?.triggerType);
    const io = sanitizeIoState(item?.io || {});
    if (triggerType === "io") {
      io.side = "inputs";
      io.outputs = {};
    }
    return { id, kind: "trigger", triggerType, io, button: sanitizeButton(item) };
  }
  const taskId = String(item?.taskId || "").trim();
  if (!taskId) return null;
  return { id, kind: "task", taskId };
}

function sanitizeGroupNodes(nodes) {
  const cleaned = (Array.isArray(nodes) ? nodes : []).map(sanitizeNode).filter(Boolean);
  const triggers = cleaned.filter((item) => item.kind === "trigger");
  const tasks = cleaned.filter((item) => item.kind !== "trigger");
  const primary = triggers[0] ? [triggers[0], ...tasks] : tasks;
  const extraGroups = triggers.slice(1).map((trigger) => ({
    id: randomUUID(),
    nodes: [trigger],
  }));
  return { nodes: primary, extraGroups };
}

function sanitizeGroups(input = {}) {
  const rawGroups = Array.isArray(input.groups)
    ? input.groups
    : Array.isArray(input.nodes) && input.nodes.length
      ? [{ id: randomUUID(), nodes: input.nodes }]
      : [];

  const groups = [];
  for (const group of rawGroups) {
    const { nodes, extraGroups } = sanitizeGroupNodes(group?.nodes);
    if (nodes.length) {
      groups.push({
        id: String(group?.id || randomUUID()),
        nodes,
      });
    }
    groups.push(...extraGroups);
  }
  return groups;
}

export async function get() {
  const data = store.read() || {};
  let buttons = [];
  try {
    buttons = await listAmrUiOperators("button");
  } catch {
    buttons = [];
  }
  return { groups: sanitizeGroups(data), buttons };
}

function serializeTrigger(node) {
  if (!node || node.kind !== "trigger") return null;
  const out = { kind: "trigger", triggerType: node.triggerType || "" };
  if (node.triggerType === "io") {
    out.io = serializeIoBlock({ payload: node.io || {} });
  }
  if (node.triggerType === "button") {
    out.button = {
      item_id: String(node.button?.item_id || "").trim(),
      name: String(node.button?.name || "").trim(),
    };
  }
  return out;
}

async function buildWindowRows(groups) {
  const taskCards = tasksService.list();
  const taskById = new Map(taskCards.map((task) => [task.id, task]));
  const names = [];
  for (const group of groups) {
    for (const node of group.nodes) {
      if (node.kind === "task") {
        const name = String(taskById.get(node.taskId)?.name || "").trim();
        if (name) names.push(name);
      }
    }
  }
  const jsonByName = await getAmrDataTaskJsonByNames(names);

  return groups.map((group, index) => {
    const windowName = `window${index + 1}`;
    const trigger = group.nodes.find((node) => node.kind === "trigger") || null;
    const tasks = group.nodes
      .filter((node) => node.kind === "task")
      .map((node) => {
        const card = taskById.get(node.taskId);
        const name = String(card?.name || "").trim();
        return {
          name,
          taskId: node.taskId,
          task_json: name ? jsonByName.get(name) ?? null : null,
        };
      });

    return {
      window_name: windowName,
      window_index: index + 1,
      group_id: group.id,
      order_json: {
        window: windowName,
        groupId: group.id,
        trigger: serializeTrigger(trigger),
        tasks,
      },
    };
  });
}

export async function save(input = {}) {
  const next = { groups: sanitizeGroups(input) };
  store.write(next);
  await saveAmrOrderRunAuto(await buildWindowRows(next.groups));
  return next;
}
