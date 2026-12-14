import { Router } from "express";
import {
  generateTelegramLinkCode,
  getTelegramStatus,
  unlinkTelegram,
  updateTelegramPreferences
} from "../controllers/telegram.controller.js";
import { requireAuth } from "../middleware/auth.js";

export const telegramRouter = Router();

telegramRouter.get("/status", requireAuth, getTelegramStatus);
telegramRouter.post("/link-code", requireAuth, generateTelegramLinkCode);
telegramRouter.delete("/link", requireAuth, unlinkTelegram);
telegramRouter.patch("/preferences", requireAuth, updateTelegramPreferences);
