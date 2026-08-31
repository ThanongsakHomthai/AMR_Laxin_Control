import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import * as controller from "./heartbeat.controller.js";

export const heartbeatRouter = Router();

heartbeatRouter.post("/", controller.ping);
heartbeatRouter.post("/:source", controller.ping);
heartbeatRouter.get("/", requireAuth, controller.list);
heartbeatRouter.get("/:source", requireAuth, controller.getOne);
