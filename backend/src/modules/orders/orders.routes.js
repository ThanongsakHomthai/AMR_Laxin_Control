import { Router } from "express";
import * as controller from "./orders.controller.js";

export const ordersRouter = Router();

ordersRouter.get("/active", controller.getActive);
ordersRouter.post("/:id/start", controller.start);
ordersRouter.post("/:id/cancel", controller.cancel);
