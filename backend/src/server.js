import express from "express";
import cors from "cors";
import { env } from "./config/env.js";
import { requireAuth } from "./middleware/auth.js";
import { errorHandler, notFound } from "./middleware/error.js";
import { getPool } from "./db/mysql.js";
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

const app = express();

app.use(
  cors({
    origin(origin, callback) {
      callback(null, corsOriginAllowed(origin));
    },
  })
);
app.use(express.json({ limit: "4mb" }));

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, service: "aitech-api" });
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

async function boot() {
  try {
    await getPool();
    await getAppSettingsMap();
    console.log(`MySQL connected (${env.db.host}/${env.db.database})`);
    const synced = await syncTasksToDatabase();
    console.log(`task cards synced (${synced})`);
  } catch (err) {
    console.error("MySQL connection failed:", err.message);
  }

  app.listen(env.port, () => {
    console.log(`aitech API listening on http://127.0.0.1:${env.port}`);
  });
}

boot();
