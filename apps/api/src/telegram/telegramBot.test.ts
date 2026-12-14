import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { handleTelegramUpdate, type BotStore, type LinkedUser } from "./botHandlers.js";
import { processDeadlineReminders, type DeadlineReminderStore } from "./deadlineReminders.js";
import type { SendMessageOptions, TelegramApiClient } from "./types.js";

function createMockClient() {
  const sent: Array<{ chatId: string | number; text: string; options?: SendMessageOptions }> = [];
  const edited: Array<{ chatId: string | number; messageId: number; text: string }> = [];
  const answered: Array<{ id: string; text?: string }> = [];

  const client: TelegramApiClient = {
    async sendMessage(chatId, text, options) {
      sent.push({ chatId, text, options });
    },
    async editMessageText(chatId, messageId, text) {
      edited.push({ chatId, messageId, text });
    },
    async answerCallbackQuery(id, text) {
      answered.push({ id, text });
    },
    async getUpdates() {
      return [];
    }
  };

  return { client, sent, edited, answered };
}

function createMockStore(initialUser?: LinkedUser): {
  store: BotStore;
  state: {
    notificationsEnabled: boolean;
    acceptedInvites: string[];
    declinedInvites: string[];
    ownerNotifications: Array<{ inviteId: string; decision: "accepted" | "declined" }>;
  };
} {
  let linkedUser: LinkedUser | null = initialUser ?? null;
  const state = {
    notificationsEnabled: initialUser?.telegramNotificationsEnabled ?? true,
    acceptedInvites: [] as string[],
    declinedInvites: [] as string[],
    ownerNotifications: [] as Array<{ inviteId: string; decision: "accepted" | "declined" }>
  };

  const store: BotStore = {
    async findUserByChatId(chatId) {
      return linkedUser && linkedUser.telegramChatId === chatId ? linkedUser : null;
    },
    async linkUserByCode(code, chatId) {
      if (code === "EXPIRED") return { ok: false, reason: "expired" };
      if (code !== "EM-123456") return { ok: false, reason: "invalid" };
      linkedUser = {
        id: "user-1",
        name: "Иван",
        realName: "Иван Петров",
        telegramChatId: chatId,
        telegramNotificationsEnabled: true
      };
      return { ok: true, user: linkedUser };
    },
    async setNotificationsEnabled(_userId, enabled) {
      state.notificationsEnabled = enabled;
      if (linkedUser) linkedUser.telegramNotificationsEnabled = enabled;
    },
    async listUserProjects() {
      return [
        {
          title: "EduMatch Bot",
          status: "IN_PROGRESS",
          roleLabel: "Backend",
          deadlineAt: new Date("2026-12-20T00:00:00Z")
        }
      ];
    },
    async listPendingInvites() {
      return [
        {
          id: "inv-1",
          projectTitle: "Smart Team",
          roleTitle: "Frontend",
          hoursPerWeek: 10,
          ownerName: "Анна"
        }
      ];
    },
    async acceptInvite(inviteId) {
      state.acceptedInvites.push(inviteId);
    },
    async declineInvite(inviteId) {
      state.declinedInvites.push(inviteId);
    },
    async notifyOwner(inviteId, decision) {
      state.ownerNotifications.push({ inviteId, decision });
    }
  };

  return { store, state };
}

describe("Telegram bot handlers", () => {
  it("links account with valid /start code and rejects invalid/expired codes", async () => {
    const { client, sent } = createMockClient();
    const { store } = createMockStore();

    await handleTelegramUpdate(
      { update_id: 1, message: { message_id: 1, chat: { id: 100, type: "private" }, text: "/start BAD" } },
      client,
      store
    );
    assert.match(sent[0].text, /Неверный код/);

    await handleTelegramUpdate(
      { update_id: 2, message: { message_id: 2, chat: { id: 100, type: "private" }, text: "/start EXPIRED" } },
      client,
      store
    );
    assert.match(sent[1].text, /Срок действия кода истёк/);

    await handleTelegramUpdate(
      {
        update_id: 3,
        message: {
          message_id: 3,
          chat: { id: 100, type: "private" },
          from: { id: 100, username: "ivan_dev" },
          text: "/start EM-123456"
        }
      },
      client,
      store
    );
    assert.match(sent[2].text, /успешно привязан/);
  });

  it("handles /projects, /invites, /off, and /on commands", async () => {
    const { client, sent } = createMockClient();
    const { store, state } = createMockStore({
      id: "user-1",
      name: "Иван",
      realName: null,
      telegramChatId: "100",
      telegramNotificationsEnabled: true
    });

    await handleTelegramUpdate(
      { update_id: 10, message: { message_id: 1, chat: { id: 100, type: "private" }, text: "/projects" } },
      client,
      store
    );
    assert.match(sent[0].text, /EduMatch Bot/);

    await handleTelegramUpdate(
      { update_id: 11, message: { message_id: 2, chat: { id: 100, type: "private" }, text: "/invites" } },
      client,
      store
    );
    assert.match(sent[1].text, /Smart Team/);
    assert.equal(sent[1].options?.reply_markup?.inline_keyboard[0][0].callback_data, "invite:accept:inv-1");
    assert.equal(sent[1].options?.reply_markup?.inline_keyboard[0][1].callback_data, "invite:decline:inv-1");

    await handleTelegramUpdate(
      { update_id: 12, message: { message_id: 3, chat: { id: 100, type: "private" }, text: "/off" } },
      client,
      store
    );
    assert.equal(state.notificationsEnabled, false);
    assert.match(sent[2].text, /отключены/);

    await handleTelegramUpdate(
      { update_id: 13, message: { message_id: 4, chat: { id: 100, type: "private" }, text: "/on" } },
      client,
      store
    );
    assert.equal(state.notificationsEnabled, true);
    assert.match(sent[3].text, /включены/);
  });

  it("processes accept and decline inline callbacks and notifies owner", async () => {
    const { client, edited, answered } = createMockClient();
    const { store, state } = createMockStore({
      id: "user-1",
      name: "Иван",
      realName: null,
      telegramChatId: "100",
      telegramNotificationsEnabled: true
    });

    await handleTelegramUpdate(
      {
        update_id: 20,
        callback_query: {
          id: "cq-1",
          from: { id: 100 },
          message: { message_id: 55, chat: { id: 100, type: "private" }, text: "Приглашение" },
          data: "invite:accept:inv-1"
        }
      },
      client,
      store
    );

    assert.deepEqual(state.acceptedInvites, ["inv-1"]);
    assert.deepEqual(state.ownerNotifications[0], { inviteId: "inv-1", decision: "accepted" });
    assert.match(edited[0].text, /Приглашение принято/);
    assert.equal(answered[0].id, "cq-1");

    await handleTelegramUpdate(
      {
        update_id: 21,
        callback_query: {
          id: "cq-2",
          from: { id: 100 },
          message: { message_id: 56, chat: { id: 100, type: "private" }, text: "Приглашение 2" },
          data: "invite:decline:inv-2"
        }
      },
      client,
      store
    );

    assert.deepEqual(state.declinedInvites, ["inv-2"]);
    assert.deepEqual(state.ownerNotifications[1], { inviteId: "inv-2", decision: "declined" });
    assert.match(edited[1].text, /Приглашение отклонено/);
  });
});

describe("Deadline reminders", () => {
  it("sends reminders once per window and skips already-sent reminders", async () => {
    const { client, sent } = createMockClient();
    const sentKeys = new Set<string>();
    const now = new Date("2026-12-14T10:00:00Z");

    const deadlineStore: DeadlineReminderStore = {
      async findProjectsWithUpcomingDeadlines() {
        return [
          {
            projectId: "proj-1",
            projectTitle: "Курсовой проект",
            deadlineAt: new Date("2026-12-15T04:00:00Z"),
            recipients: [
              { userId: "u1", telegramChatId: "101" },
              { userId: "u2", telegramChatId: "102" }
            ]
          }
        ];
      },
      async hasReminderBeenSent(projectId, userId, windowKey) {
        return sentKeys.has(`${projectId}:${userId}:${windowKey}`);
      },
      async markReminderSent(projectId, userId, windowKey) {
        sentKeys.add(`${projectId}:${userId}:${windowKey}`);
      }
    };

    const firstRun = await processDeadlineReminders(client, deadlineStore, now);
    assert.equal(firstRun, 2);
    assert.equal(sent.length, 2);
    assert.match(sent[0].text, /Курсовой проект/);

    const secondRun = await processDeadlineReminders(client, deadlineStore, now);
    assert.equal(secondRun, 0);
    assert.equal(sent.length, 2);
  });
});
