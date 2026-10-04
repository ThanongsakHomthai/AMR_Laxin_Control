export function notFound(_req, res) {
  res.status(404).json({ error: "ไม่พบเส้นทางนี้" });
}

export function errorHandler(err, _req, res, _next) {
  const busy = err.code === "ER_CON_COUNT_ERROR" || /Queue limit reached/i.test(err.message || "");
  const status = busy ? 503 : err.status || 500;
  res.status(status).json({
    error: busy ? "เซิร์ฟเวอร์กำลังรับคำขอหนาแน่น กรุณาลองใหม่" : err.message || "เกิดข้อผิดพลาดที่เซิร์ฟเวอร์",
    ...(err.field ? { field: err.field } : {}),
    ...(Array.isArray(err.offline) ? { offline: err.offline } : {}),
    ...(Array.isArray(err.failedWindows) ? { failedWindows: err.failedWindows } : {}),
  });
}
