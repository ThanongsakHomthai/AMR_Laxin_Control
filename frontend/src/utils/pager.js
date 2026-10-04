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
