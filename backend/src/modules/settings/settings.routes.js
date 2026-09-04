import { Router } from "express";
import { requireAdmin, requireAuth } from "../../middleware/auth.js";
import * as controller from "./settings.controller.js";

export const settingsRouter = Router();

settingsRouter.get("/public", controller.publicList);
settingsRouter.get("/", requireAuth, controller.list);
settingsRouter.put("/", requireAuth, requireAdmin, controller.save);
