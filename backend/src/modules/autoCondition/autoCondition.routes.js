import { Router } from "express";
import * as controller from "./autoCondition.controller.js";

export const autoConditionRouter = Router();

autoConditionRouter.get("/", controller.get);
autoConditionRouter.put("/", controller.save);
