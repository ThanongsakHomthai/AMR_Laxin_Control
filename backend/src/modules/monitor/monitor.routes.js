import { Router } from "express";
import * as controller from "./monitor.controller.js";

export const monitorRouter = Router();

monitorRouter.get("/", controller.get);
monitorRouter.put("/", controller.save);
monitorRouter.get("/windows", controller.listWindows);
monitorRouter.get("/programs", controller.listPrograms);
monitorRouter.patch("/status", controller.setStatus);
monitorRouter.patch("/count", controller.setCount);
monitorRouter.post("/run", controller.syncRun);
monitorRouter.post("/images", controller.uploadImage);
