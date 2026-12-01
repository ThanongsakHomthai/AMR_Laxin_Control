import { Router } from "express";
import * as controller from "./logs.controller.js";

export const logsRouter = Router();

logsRouter.get("/files", controller.listFiles);
logsRouter.get("/content", controller.readContent);
logsRouter.get("/export", controller.exportFile);
logsRouter.get("/battery", controller.listBattery);
logsRouter.get("/battery/content", controller.readBatteryContent);
logsRouter.get("/battery/export", controller.exportBattery);
