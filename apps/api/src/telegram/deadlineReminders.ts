import { prisma } from "../config/prisma.js";
import { sendAndLogTelegramMessage, type DeliveryLogStore } from "./deliveryService.js";
import type { TelegramApiClient } from "./types.js";

export type DeadlineProjectTarget = {
  projectId: string;
  projectTitle: string;
  deadlineAt: Date;
  recipients: Array<{
    userId: string;
    telegramChatId: string;
  }>;
};

export interface DeadlineReminderStore {
  findProjectsWithUpcomingDeadlines(now: Date, maxWindowMs: number): Promise<DeadlineProjectTarget[]>;
  hasReminderBeenSent(projectId: string, userId: string, windowKey: string): Promise<boolean>;
  markReminderSent(projectId: string, userId: string, windowKey: string): Promise<void>;
}

const REMINDER_WINDOWS = [
  { key: "24h", maxMs: 24 * 60 * 60 * 1000, label: "менее 24 часов" },
  { key: "3d", maxMs: 72 * 60 * 60 * 1000, label: "менее 3 дней" }
] as const;

export function createPrismaDeadlineStore(): DeadlineReminderStore {
  return {
    async findProjectsWithUpcomingDeadlines(now, maxWindowMs) {
      const horizon = new Date(now.getTime() + maxWindowMs);
      const projects = await prisma.project.findMany({
        where: {
          status: { in: ["OPEN", "IN_PROGRESS"] },
          deadlineAt: {
            gt: now,
            lte: horizon
          }
        },
        include: {
          owner: {
            select: {
              id: true,
              telegramChatId: true,
              telegramNotificationsEnabled: true
            }
          },
          members: {
            include: {
              user: {
                select: {
                  id: true,
                  telegramChatId: true,
                  telegramNotificationsEnabled: true
                }
              }
            }
          }
        }
      });

      return projects
        .filter((p): p is typeof p & { deadlineAt: Date } => p.deadlineAt !== null)
        .map((p) => {
          const recipientMap = new Map<string, string>();
          if (p.owner.telegramChatId && p.owner.telegramNotificationsEnabled) {
            recipientMap.set(p.owner.id, p.owner.telegramChatId);
          }
          for (const m of p.members) {
            if (m.user.telegramChatId && m.user.telegramNotificationsEnabled) {
              recipientMap.set(m.user.id, m.user.telegramChatId);
            }
          }

          return {
            projectId: p.id,
            projectTitle: p.title,
            deadlineAt: p.deadlineAt,
            recipients: Array.from(recipientMap.entries()).map(([userId, telegramChatId]) => ({
              userId,
              telegramChatId
            }))
          };
        });
    },

    async hasReminderBeenSent(projectId, userId, windowKey) {
      const found = await prisma.deadlineReminder.findUnique({
        where: {
          projectId_userId_windowKey: { projectId, userId, windowKey }
        },
        select: { id: true }
      });
      return found !== null;
    },

    async markReminderSent(projectId, userId, windowKey) {
      await prisma.deadlineReminder.upsert({
        where: {
          projectId_userId_windowKey: { projectId, userId, windowKey }
        },
        update: {},
        create: { projectId, userId, windowKey }
      });
    }
  };
}

export async function processDeadlineReminders(
  client: TelegramApiClient,
  store: DeadlineReminderStore = createPrismaDeadlineStore(),
  now: Date = new Date(),
  deliveryStore?: DeliveryLogStore
): Promise<number> {
  const maxWindowMs = REMINDER_WINDOWS[REMINDER_WINDOWS.length - 1].maxMs;
  const projects = await store.findProjectsWithUpcomingDeadlines(now, maxWindowMs);
  let sentCount = 0;

  for (const project of projects) {
    const remainingMs = project.deadlineAt.getTime() - now.getTime();
    if (remainingMs <= 0) continue;

    const matchedWindow = REMINDER_WINDOWS.find((w) => remainingMs <= w.maxMs);
    if (!matchedWindow) continue;

    const hoursLeft = Math.max(1, Math.ceil(remainingMs / (60 * 60 * 1000)));
    const dateStr = project.deadlineAt.toLocaleDateString("ru-RU");

    for (const recipient of project.recipients) {
      const alreadySent = await store.hasReminderBeenSent(
        project.projectId,
        recipient.userId,
        matchedWindow.key
      );
      if (alreadySent) continue;

      const text =
        `⏰ Напоминание о дедлайне!\n\n` +
        `Проект: «${project.projectTitle}»\n` +
        `Дата дедлайна: ${dateStr} (осталось ~${hoursLeft} ч, ${matchedWindow.label}).`;

      try {
        const sent = deliveryStore
          ? await sendAndLogTelegramMessage(
              client,
              {
                userId: recipient.userId,
                chatId: recipient.telegramChatId,
                kind: "DEADLINE_REMINDER",
                referenceId: project.projectId,
                text
              },
              deliveryStore,
              now
            )
          : await client.sendMessage(recipient.telegramChatId, text).then(() => true);

        if (sent) {
          await store.markReminderSent(project.projectId, recipient.userId, matchedWindow.key);
          sentCount++;
        }
      } catch (err) {
        console.error("Failed to send deadline reminder:", err);
      }
    }
  }

  return sentCount;
}
