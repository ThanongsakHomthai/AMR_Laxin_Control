export function notFound(_req, res) {
  res.status(404).json({ error: "ไม่พบเส้นทางนี้" });
}

export function errorHandler(err, _req, res, _next) {
  const status = err.status || 500;
  res.status(status).json({
    error: err.message || "เกิดข้อผิดพลาดที่เซิร์ฟเวอร์",
    ...(err.field ? { field: err.field } : {}),
    ...(Array.isArray(err.offline) ? { offline: err.offline } : {}),
  });
}
