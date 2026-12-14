import crypto from "node:crypto";
import { z } from "zod";
import { env } from "../config/env.js";
import { prisma } from "../config/prisma.js";
import { asyncHandler } from "../utils/asyncHandler.js";

const preferencesSchema = z.object({
  notificationsEnabled: z.boolean()
});

function buildDeepLink(code: string | null): string | null {
  if (!code || !env.TELEGRAM_BOT_USERNAME) return null;
  const username = env.TELEGRAM_BOT_USERNAME.replace(/^@/, "");
  return `https://t.me/${username}?start=${code}`;
}

export const getTelegramStatus = asyncHandler(async (req, res) => {
  const user = await prisma.user.findUnique({
    where: { id: req.user!.userId },
    select: {
      telegramChatId: true,
      telegramUsername: true,
      telegramNotificationsEnabled: true,
      telegramLinkCode: true,
      telegramLinkCodeExpiresAt: true
    }
  });

  if (!user) {
    return res.status(404).json({ message: "User not found" });
  }

  const hasValidCode =
    Boolean(user.telegramLinkCode) &&
    Boolean(user.telegramLinkCodeExpiresAt) &&
    user.telegramLinkCodeExpiresAt!.getTime() > Date.now();

  const activeCode = hasValidCode ? user.telegramLinkCode : null;

  return res.json({
    linked: Boolean(user.telegramChatId),
    telegramUsername: user.telegramUsername,
    notificationsEnabled: user.telegramNotificationsEnabled,
    botUsername: env.TELEGRAM_BOT_USERNAME || null,
    linkCode: activeCode,
    linkCodeExpiresAt: hasValidCode ? user.telegramLinkCodeExpiresAt!.toISOString() : null,
    deepLink: buildDeepLink(activeCode)
  });
});

export const generateTelegramLinkCode = asyncHandler(async (req, res) => {
  const code = `EM-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000);

  await prisma.user.update({
    where: { id: req.user!.userId },
    data: {
      telegramLinkCode: code,
      telegramLinkCodeExpiresAt: expiresAt
    }
  });

  return res.status(201).json({
    code,
    expiresAt: expiresAt.toISOString(),
    botUsername: env.TELEGRAM_BOT_USERNAME || null,
    deepLink: buildDeepLink(code)
  });
});

export const unlinkTelegram = asyncHandler(async (req, res) => {
  await prisma.user.update({
    where: { id: req.user!.userId },
    data: {
      telegramChatId: null,
      telegramUsername: null,
      telegramLinkCode: null,
      telegramLinkCodeExpiresAt: null
    }
  });

  return res.json({ linked: false });
});

export const updateTelegramPreferences = asyncHandler(async (req, res) => {
  const input = preferencesSchema.parse(req.body);

  const user = await prisma.user.update({
    where: { id: req.user!.userId },
    data: {
      telegramNotificationsEnabled: input.notificationsEnabled
    },
    select: {
      telegramNotificationsEnabled: true
    }
  });

  return res.json({
    notificationsEnabled: user.telegramNotificationsEnabled
  });
});
