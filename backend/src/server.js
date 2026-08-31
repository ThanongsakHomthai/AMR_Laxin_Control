import express from "express";
import cors from "cors";
import { env } from "./config/env.js";
import { requireAuth } from "./middleware/auth.js";
import { errorHandler, notFound } from "./middleware/error.js";
import { getPool } from "./db/mysql.js";
import { authRouter } from "./modules/auth/auth.routes.js";
import { tasksRouter } from "./modules/tasks/tasks.routes.js";
import { iotRouter } from "./modules/iot/iot.routes.js";
import { ordersRouter } from "./modules/orders/orders.routes.js";
import { heartbeatRouter } from "./modules/heartbeat/heartbeat.routes.js";

const app = express();

app.use(cors({ origin: ["http://localhost:5173", "http://127.0.0.1:5173"] }));
app.use(express.json({ limit: "1mb" }));

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, service: "marco-api" });
});

app.use("/api/auth", authRouter);
app.use("/api/tasks", requireAuth, tasksRouter);
app.use("/api/iot", requireAuth, iotRouter);
app.use("/api/orders", requireAuth, ordersRouter);
app.use("/api/heartbeat", heartbeatRouter);

app.use(notFound);
app.use(errorHandler);

async function boot() {
  try {
    await getPool();
    console.log(`MySQL connected (${env.db.host}/${env.db.database})`);
  } catch (err) {
    console.error("MySQL connection failed:", err.message);
  }

  app.listen(env.port, () => {
    console.log(`MARCO API listening on http://127.0.0.1:${env.port}`);
  });
}

boot();
