export function pageCountForLength(length, pageSize) {
  return Math.max(1, Math.ceil(length / pageSize));
}

export function clampPage(page, pageCount) {
  const total = Math.max(1, pageCount);
  return Math.min(Math.max(1, page), total);
}

/** Semi auto grid: 6×3 cells; last slot on the final page is the “add” card. */
export function paginateTaskGrid(tasks, page, slotsPerPage = 18) {
  const totalSlots = tasks.length + 1;
  const pageCount = pageCountForLength(totalSlots, slotsPerPage);
  const safePage = clampPage(page, pageCount);
  const start = (safePage - 1) * slotsPerPage;
  const end = start + slotsPerPage;
  const pagedTasks = tasks.slice(start, Math.min(end, tasks.length));
  const addIndex = tasks.length;
  const showAdd = addIndex >= start && addIndex < end;
  return { pagedTasks, showAdd, pageCount, safePage };
}

const TASK_FOCUS_KEY = "aitech.semi.taskFocus";

export function taskPageForIndex(index, slotsPerPage = 18) {
  if (!Number.isFinite(index) || index < 0) return 1;
  return Math.floor(index / slotsPerPage) + 1;
}

export function readTaskFocus() {
  try {
    const data = JSON.parse(sessionStorage.getItem(TASK_FOCUS_KEY) || "{}");
    return {
      page: Number(data.page) || 1,
      savedId: String(data.savedId || ""),
    };
  } catch {
    return { page: 1, savedId: "" };
  }
}

export function writeTaskFocus(patch = {}) {
  const next = { ...readTaskFocus(), ...patch };
  sessionStorage.setItem(TASK_FOCUS_KEY, JSON.stringify(next));
  return next;
}
