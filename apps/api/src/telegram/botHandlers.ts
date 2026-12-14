import { prisma } from "../config/prisma.js";
import {
  InviteActionError,
  acceptInviteInDb,
  declineInviteInDb,
  notifyOwnerAboutInviteResponse
} from "./inviteService.js";
import type { TelegramApiClient, TelegramUpdate } from "./types.js";

export type LinkedUser = {
  id: string;
  name: string;
  realName: string | null;
  telegramChatId: string | null;
  telegramNotificationsEnabled: boolean;
};

export type UserProjectSummary = {
  title: string;
  status: string;
  roleLabel: string;
  deadlineAt: Date | null;
};

export type PendingInviteSummary = {
  id: string;
  projectTitle: string;
  roleTitle: string;
  hoursPerWeek: number;
  ownerName: string;
};

export interface BotStore {
  findUserByChatId(chatId: string): Promise<LinkedUser | null>;
  linkUserByCode(
    code: string,
    chatId: string,
    username: string | null
  ): Promise<{ ok: true; user: LinkedUser } | { ok: false; reason: "invalid" | "expired" }>;
  setNotificationsEnabled(userId: string, enabled: boolean): Promise<void>;
  listUserProjects(userId: string): Promise<UserProjectSummary[]>;
  listPendingInvites(userId: string): Promise<PendingInviteSummary[]>;
  acceptInvite(inviteId: string, userId: string): Promise<void>;
  declineInvite(inviteId: string, userId: string): Promise<void>;
  notifyOwner(inviteId: string, decision: "accepted" | "declined", client: TelegramApiClient): Promise<void>;
}

export function createPrismaBotStore(): BotStore {
  return {
    async findUserByChatId(chatId) {
      return prisma.user.findUnique({
        where: { telegramChatId: chatId },
        select: {
          id: true,
          name: true,
          realName: true,
          telegramChatId: true,
          telegramNotificationsEnabled: true
        }
      });
    },

    async linkUserByCode(code, chatId, username) {
      const user = await prisma.user.findUnique({
        where: { telegramLinkCode: code },
        select: {
          id: true,
          name: true,
          realName: true,
          telegramLinkCodeExpiresAt: true
        }
      });

      if (!user) return { ok: false, reason: "invalid" };
      if (!user.telegramLinkCodeExpiresAt || user.telegramLinkCodeExpiresAt.getTime() < Date.now()) {
        return { ok: false, reason: "expired" };
      }

      const updated = await prisma.user.update({
        where: { id: user.id },
        data: {
          telegramChatId: chatId,
          telegramUsername: username,
          telegramNotificationsEnabled: true,
          telegramLinkCode: null,
          telegramLinkCodeExpiresAt: null
        },
        select: {
          id: true,
          name: true,
          realName: true,
          telegramChatId: true,
          telegramNotificationsEnabled: true
        }
      });

      return { ok: true, user: updated };
    },

    async setNotificationsEnabled(userId, enabled) {
      await prisma.user.update({
        where: { id: userId },
        data: { telegramNotificationsEnabled: enabled }
      });
    },

    async listUserProjects(userId) {
      const projects = await prisma.project.findMany({
        where: {
          OR: [{ ownerId: userId }, { members: { some: { userId } } }]
        },
        include: {
          members: {
            where: { userId },
            select: { role: true }
          }
        },
        orderBy: { updatedAt: "desc" }
      });

      return projects.map((project) => ({
        title: project.title,
        status: project.status,
        roleLabel:
          project.ownerId === userId ? "Автор проекта" : project.members[0]?.role || "Участник",
        deadlineAt: project.deadlineAt
      }));
    },

    async listPendingInvites(userId) {
      const invites = await prisma.invite.findMany({
        where: {
          userId,
          direction: "invite",
          status: "PENDING"
        },
        include: {
          role: {
            include: {
              project: {
                include: {
                  owner: { select: { name: true, realName: true } }
                }
              }
            }
          }
        },
        orderBy: { createdAt: "desc" }
      });

      return invites.map((inv) => ({
        id: inv.id,
        projectTitle: inv.role.project.title,
        roleTitle: inv.role.title,
        hoursPerWeek: inv.role.hoursPerWeek,
        ownerName: inv.role.project.owner.realName || inv.role.project.owner.name
      }));
    },

    async acceptInvite(inviteId, userId) {
      await acceptInviteInDb(inviteId, userId);
    },

    async declineInvite(inviteId, userId) {
      await declineInviteInDb(inviteId, userId);
    },

    async notifyOwner(inviteId, decision, client) {
      await notifyOwnerAboutInviteResponse(inviteId, decision, client);
    }
  };
}

const HELP_TEXT =
  "Доступные команды:\n" +
  "/projects — ваши проекты и дедлайны\n" +
  "/invites — активные приглашения в проекты\n" +
  "/on — включить уведомления\n" +
  "/off — отключить уведомления\n" +
  "/help — показать эту справку";

const NOT_LINKED_TEXT =
  "Ваш Telegram ещё не привязан к аккаунту EduMatch.\n" +
  "Откройте Профиль на сайте EduMatch, нажмите «Привязать Telegram» и отправьте полученный код командой:\n" +
  "/start ВАШ_КОД";

export async function handleTelegramUpdate(
  update: TelegramUpdate,
  client: TelegramApiClient,
  store: BotStore
): Promise<void> {
  if (update.callback_query) {
    await handleCallbackQuery(update, client, store);
    return;
  }

  const msg = update.message;
  if (!msg?.text) return;

  const chatId = String(msg.chat.id);
  const text = msg.text.trim();
  const [rawCommand, ...args] = text.split(/\s+/);
  const command = rawCommand.split("@")[0].toLowerCase();

  if (command === "/start") {
    const code = args[0]?.trim().toUpperCase();
    if (code) {
      const result = await store.linkUserByCode(code, chatId, msg.from?.username ?? null);
      if (!result.ok) {
        const reasonText =
          result.reason === "expired"
            ? "Срок действия кода истёк. Сгенерируйте новый код в профиле EduMatch."
            : "Неверный код привязки. Проверьте код в профиле EduMatch.";
        await client.sendMessage(chatId, reasonText);
        return;
      }

      const displayName = result.user.realName || result.user.name;
      await client.sendMessage(
        chatId,
        `✅ Аккаунт ${displayName} успешно привязан к Telegram!\nУведомления включены.\n\n${HELP_TEXT}`
      );
      return;
    }

    const existing = await store.findUserByChatId(chatId);
    if (existing) {
      const displayName = existing.realName || existing.name;
      await client.sendMessage(chatId, `Привет, ${displayName}!\n\n${HELP_TEXT}`);
    } else {
      await client.sendMessage(chatId, NOT_LINKED_TEXT);
    }
    return;
  }

  if (command === "/help") {
    await client.sendMessage(chatId, HELP_TEXT);
    return;
  }

  const user = await store.findUserByChatId(chatId);
  if (!user) {
    await client.sendMessage(chatId, NOT_LINKED_TEXT);
    return;
  }

  if (command === "/on") {
    await store.setNotificationsEnabled(user.id, true);
    await client.sendMessage(chatId, "🔔 Уведомления в Telegram включены.");
    return;
  }

  if (command === "/off") {
    await store.setNotificationsEnabled(user.id, false);
    await client.sendMessage(chatId, "🔕 Уведомления в Telegram отключены.");
    return;
  }

  if (command === "/projects") {
    const projects = await store.listUserProjects(user.id);
    if (projects.length === 0) {
      await client.sendMessage(chatId, "У вас пока нет проектов.");
      return;
    }

    const lines = projects.map((p, idx) => {
      const deadline = p.deadlineAt
        ? ` | дедлайн: ${p.deadlineAt.toLocaleDateString("ru-RU")}`
        : "";
      return `${idx + 1}. «${p.title}» — ${p.roleLabel} (${p.status})${deadline}`;
    });
    await client.sendMessage(chatId, `📁 Ваши проекты:\n\n${lines.join("\n")}`);
    return;
  }

  if (command === "/invites") {
    const invites = await store.listPendingInvites(user.id);
    if (invites.length === 0) {
      await client.sendMessage(chatId, "У вас нет активных приглашений.");
      return;
    }

    for (const inv of invites) {
      await client.sendMessage(
        chatId,
        `📩 Приглашение в проект «${inv.projectTitle}»\nРоль: ${inv.roleTitle} (${inv.hoursPerWeek} ч/нед)\nАвтор: ${inv.ownerName}`,
        {
          reply_markup: {
            inline_keyboard: [
              [
                { text: "✅ Принять", callback_data: `invite:accept:${inv.id}` },
                { text: "❌ Отказаться", callback_data: `invite:decline:${inv.id}` }
              ]
            ]
          }
        }
      );
    }
    return;
  }

  await client.sendMessage(chatId, `Неизвестная команда.\n\n${HELP_TEXT}`);
}

async function handleCallbackQuery(
  update: TelegramUpdate,
  client: TelegramApiClient,
  store: BotStore
): Promise<void> {
  const cq = update.callback_query!;
  const data = cq.data ?? "";
  const match = /^invite:(accept|decline):(.+)$/.exec(data);
  if (!match) {
    await client.answerCallbackQuery(cq.id, "Неизвестное действие");
    return;
  }

  const action = match[1] as "accept" | "decline";
  const inviteId = match[2];
  const chatId = cq.message ? String(cq.message.chat.id) : String(cq.from.id);

  const user = await store.findUserByChatId(chatId);
  if (!user) {
    await client.answerCallbackQuery(cq.id, "Сначала привяжите аккаунт EduMatch");
    return;
  }

  try {
    if (action === "accept") {
      await store.acceptInvite(inviteId, user.id);
      await store.notifyOwner(inviteId, "accepted", client);
      await client.answerCallbackQuery(cq.id, "Приглашение принято!");
      if (cq.message) {
        const baseText = cq.message.text ?? "Приглашение";
        await client.editMessageText(
          cq.message.chat.id,
          cq.message.message_id,
          `${baseText}\n\n✅ Статус: Приглашение принято`
        );
      }
    } else {
      await store.declineInvite(inviteId, user.id);
      await store.notifyOwner(inviteId, "declined", client);
      await client.answerCallbackQuery(cq.id, "Приглашение отклонено");
      if (cq.message) {
        const baseText = cq.message.text ?? "Приглашение";
        await client.editMessageText(
          cq.message.chat.id,
          cq.message.message_id,
          `${baseText}\n\n❌ Статус: Приглашение отклонено`
        );
      }
    }
  } catch (err) {
    const message =
      err instanceof InviteActionError
        ? err.message
        : err instanceof Error
          ? err.message
          : "Не удалось обработать приглашение";
    await client.answerCallbackQuery(cq.id, message);
  }
}
