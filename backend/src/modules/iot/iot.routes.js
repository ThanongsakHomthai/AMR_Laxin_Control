import { Router } from "express";
import * as controller from "./iot.controller.js";

export const iotRouter = Router();

iotRouter.get("/", controller.list);
iotRouter.get("/config", controller.listConfig);
iotRouter.get("/status-io", controller.listStatusIo);
iotRouter.post("/", controller.create);
iotRouter.get("/:id/io", controller.getIo);
iotRouter.put("/:id/io", controller.saveIo);
iotRouter.put("/:id", controller.update);
iotRouter.delete("/:id", controller.remove);
