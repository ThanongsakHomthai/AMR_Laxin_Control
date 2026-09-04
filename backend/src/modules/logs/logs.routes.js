import { Router } from "express";
import * as controller from "./logs.controller.js";

export const logsRouter = Router();

logsRouter.get("/orders", controller.listOrders);
logsRouter.get("/battery", controller.listBattery);
