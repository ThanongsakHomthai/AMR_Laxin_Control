import { Router } from "express";
import * as controller from "./monitor.controller.js";

export const monitorRouter = Router();

monitorRouter.get("/", controller.get);
monitorRouter.put("/", controller.save);
monitorRouter.get("/windows", controller.listWindows);
monitorRouter.get("/con-window-status", controller.listConWindowStatus);
monitorRouter.get("/console-logs", controller.listConsoleLogs);
monitorRouter.patch("/auto-status", controller.setAutoStatus);
monitorRouter.get("/programs", controller.listPrograms);
monitorRouter.get("/operators", controller.listOperators);
monitorRouter.patch("/status", controller.setStatus);
monitorRouter.patch("/count", controller.setCount);
monitorRouter.get("/run", controller.getRun);
monitorRouter.post("/run", controller.syncRun);
monitorRouter.get("/pictures", controller.listPictures);
monitorRouter.post("/pictures", controller.savePicture);
monitorRouter.delete("/pictures/:id", controller.removePicture);
monitorRouter.get("/images", controller.listImages);
monitorRouter.post("/images", controller.uploadImage);
monitorRouter.delete("/images/:file", controller.removeImage);
