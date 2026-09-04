import { Router } from "express";
import * as controller from "./rcs.controller.js";

export const rcsRouter = Router();

rcsRouter.get("/maps/:mapId/vertexes", controller.getMapVertexes);
rcsRouter.get("/amr/online", controller.getOnlineAmr);
rcsRouter.post("/amr/pause", controller.pauseAmr);
rcsRouter.post("/amr/resume", controller.resumeAmr);
rcsRouter.post("/task/cancel", controller.cancelTask);
