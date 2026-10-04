export const TRANSFER_KINDS = {
  monitor: "aitech.monitor",
  semiAuto: "aitech.semi-auto",
  autoCondition: "aitech.auto-condition",
};

export function stampFilename(prefix) {
  const at = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${prefix}-${at.getFullYear()}${pad(at.getMonth() + 1)}${pad(at.getDate())}-${pad(at.getHours())}${pad(at.getMinutes())}.json`;
}

export function downloadJson(filename, data) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export async function readJsonFile(file) {
  const text = await file.text();
  return JSON.parse(text);
}
