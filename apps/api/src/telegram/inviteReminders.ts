import { prisma } from "../config/prisma.js";
import { sendAndLogTelegramMessage, type DeliveryLogStore } from "./deliveryService.js";
import type { TelegramApiClient } from "./types.js";

const STALE_INVITE_MS = 24 * 60 * 60 * 1000;

export type StaleInviteTarget = {
  inviteId: string;
  userId: string;
  telegramChatId: string;
  projectTitle: string;
  roleTitle: string;
  hoursPerWeek: number;
};

export interface InviteReminderStore {
  findStalePendingInvites(cutoff: Date): Promise<StaleInviteTarget[]>;
  wasInviteReminderSentRecently(inviteId: string, since: Date): Promise<boolean>;
}

export function createPrismaInviteReminderStore(): InviteReminderStore {
  return {
    async findStalePendingInvites(cutoff) {
      const invites = await prisma.invite.findMany({
        where: {
          direction: "invite",
          status: "PENDING",
          createdAt: { lte: cutoff },
          user: {
            telegramChatId: { not: null },
            telegramNotificationsEnabled: true
          }
        },
        include: {
          user: {
            select: {
              id: true,
              telegramChatId: true
            }
          },
          role: {
            include: {
              project: { select: { title: true } }
            }
          }
        }
      });

      return invites
        .filter((inv): inv is typeof inv & { user: { id: string; telegramChatId: string } } =>
          Boolean(inv.user.telegramChatId)
        )
        .map((inv) => ({
          inviteId: inv.id,
          userId: inv.user.id,
          telegramChatId: inv.user.telegramChatId,
          projectTitle: inv.role.project.title,
          roleTitle: inv.role.title,
          hoursPerWeek: inv.role.hoursPerWeek
        }));
    },

    async wasInviteReminderSentRecently(inviteId, since) {
      const existing = await prisma.telegramDeliveryLog.findFirst({
        where: {
          kind: "INVITE_REMINDER",
          referenceId: inviteId,
          createdAt: { gte: since }
        },
        select: { id: true }
      });
      return existing !== null;
    }
  };
}

export async function processUnansweredInviteReminders(
  client: TelegramApiClient,
  store: InviteReminderStore = createPrismaInviteReminderStore(),
  deliveryStore?: DeliveryLogStore,
  now: Date = new Date()
): Promise<number> {
  const cutoff = new Date(now.getTime() - STALE_INVITE_MS);
  const invites = await store.findStalePendingInvites(cutoff);
  let sentCount = 0;

  for (const inv of invites) {
    const alreadySent = await store.wasInviteReminderSentRecently(inv.inviteId, cutoff);
    if (alreadySent) continue;

    const text =
      `⏳ Напоминание о приглашении!\n\n` +
      `Вы ещё не ответили на приглашение в проект «${inv.projectTitle}»\n` +
      `Роль: ${inv.roleTitle} (${inv.hoursPerWeek} ч/нед)`;

    const ok = await sendAndLogTelegramMessage(
      client,
      {
        userId: inv.userId,
        chatId: inv.telegramChatId,
        kind: "INVITE_REMINDER",
        referenceId: inv.inviteId,
        text,
        options: {
          reply_markup: {
            inline_keyboard: [
              [
                { text: "✅ Принять", callback_data: `invite:accept:${inv.inviteId}` },
                { text: "❌ Отказаться", callback_data: `invite:decline:${inv.inviteId}` }
              ]
            ]
          }
        }
      },
      deliveryStore,
      now
    );

    if (ok) sentCount++;
  }

  return sentCount;
}
