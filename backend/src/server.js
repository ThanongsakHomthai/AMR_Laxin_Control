import express from "express";
import cors from "cors";
import { env } from "./config/env.js";
import { requireAuth } from "./middleware/auth.js";
import { errorHandler, notFound } from "./middleware/error.js";
import { getPool, isPoolReady } from "./db/mysql.js";
import { corsOriginAllowed, getAppSettingsMap } from "./modules/settings/settings.service.js";
import { authRouter } from "./modules/auth/auth.routes.js";
import { tasksRouter } from "./modules/tasks/tasks.routes.js";
import { iotRouter } from "./modules/iot/iot.routes.js";
import { ordersRouter } from "./modules/orders/orders.routes.js";
import { heartbeatRouter } from "./modules/heartbeat/heartbeat.routes.js";
import { rcsRouter } from "./modules/rcs/rcs.routes.js";
import { autoConditionRouter } from "./modules/autoCondition/autoCondition.routes.js";
import { monitorRouter } from "./modules/monitor/monitor.routes.js";
import { getImage as getMonitorImage } from "./modules/monitor/monitor.controller.js";
import { logsRouter } from "./modules/logs/logs.routes.js";
import { settingsRouter } from "./modules/settings/settings.routes.js";
import { syncToDatabase as syncTasksToDatabase } from "./modules/tasks/tasks.service.js";
import { startAmrRawDataPoller } from "./modules/rcs/rcs.service.js";
import { startOrderCreateWatcher } from "./modules/orders/orders.service.js";

const app = express();

app.use(
  cors({
    origin(origin, callback) {
      callback(null, corsOriginAllowed(origin));
    },
  })
);
app.use(express.json({ limit: "4mb" }));

app.use((req, res, next) => {
  const started = Date.now();
  res.on("finish", () => {
    const ms = Date.now() - started;
    if (ms < 300 || req.path === "/api/health") return;
    console.warn(`slow ${req.method} ${req.originalUrl} ${ms}ms ${res.statusCode}`);
  });
  next();
});

app.get("/api/health", (_req, res) => {
  const rss = process.memoryUsage().rss;
  res.json({
    ok: true,
    service: "aitech-api",
    uptimeMs: Math.round(process.uptime() * 1000),
    rssMb: Math.round(rss / 1048576),
    db: isPoolReady() ? "up" : "pending",
  });
});

app.use("/api/auth", authRouter);
app.use("/api/tasks", requireAuth, tasksRouter);
app.use("/api/iot", requireAuth, iotRouter);
app.use("/api/orders", requireAuth, ordersRouter);
app.use("/api/heartbeat", heartbeatRouter);
app.use("/api/rcs", requireAuth, rcsRouter);
app.use("/api/auto-condition", requireAuth, autoConditionRouter);
app.get("/api/monitor/images/:file", getMonitorImage);
app.use("/api/monitor", requireAuth, monitorRouter);
app.use("/api/logs", requireAuth, logsRouter);
app.use("/api/settings", settingsRouter);

app.use(notFound);
app.use(errorHandler);

async function connectDatabase() {
  try {
    await getPool();
    await getAppSettingsMap();
    console.log(`MySQL connected (${env.db.host}:${env.db.port}/${env.db.database})`);
  } catch (err) {
    console.error("MySQL connection failed:", err.message);
    return;
  }
  try {
    const synced = await syncTasksToDatabase();
    console.log(`task cards synced (${synced})`);
  } catch (err) {
    console.error("task sync failed:", err.message);
  }
  startAmrRawDataPoller(1000);
  startOrderCreateWatcher(1000);
}

function boot() {
  const server = app.listen(env.port, env.host, () => {
    console.log(`aitech API listening on http://${env.host}:${env.port}`);
    connectDatabase();
  });
  server.keepAliveTimeout = 65000;
  server.headersTimeout = 66000;
  server.on("error", (err) => {
    console.error("API listen failed:", err.message);
    process.exit(1);
  });
}

boot();
