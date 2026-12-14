import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { handleTelegramUpdate, type BotStore, type LinkedUser } from "./botHandlers.js";
import { processDeadlineReminders, type DeadlineReminderStore } from "./deadlineReminders.js";
import {
  retryFailedDeliveries,
  sendAndLogTelegramMessage,
  type DeliveryLogRecord,
  type DeliveryLogStore
} from "./deliveryService.js";
import { processUnansweredInviteReminders, type InviteReminderStore } from "./inviteReminders.js";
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

describe("Delivery log and retry", () => {
  it("logs failed delivery and retries it when Telegram recovers", async () => {
    let shouldFail = true;
    const sent: string[] = [];
    const client: TelegramApiClient = {
      async sendMessage(_chatId, text) {
        if (shouldFail) throw new Error("Network timeout");
        sent.push(text);
      },
      async editMessageText() {},
      async answerCallbackQuery() {},
      async getUpdates() {
        return [];
      }
    };

    const records: Array<DeliveryLogRecord & { nextRetryAt: Date | null; lastError: string | null }> = [];
    const deliveryStore: DeliveryLogStore = {
      async createLog(data) {
        const rec = {
          id: `log-${records.length + 1}`,
          userId: data.userId ?? null,
          chatId: data.chatId,
          kind: data.kind,
          referenceId: data.referenceId ?? null,
          payload: data.payload,
          optionsJson: data.optionsJson ?? null,
          status: "PENDING",
          attempts: 0,
          nextRetryAt: null,
          lastError: null
        };
        records.push(rec);
        return rec;
      },
      async markSent(id, attempts) {
        const rec = records.find((r) => r.id === id)!;
        rec.status = "SENT";
        rec.attempts = attempts;
        rec.nextRetryAt = null;
        rec.lastError = null;
      },
      async markFailed(id, attempts, lastError, nextRetryAt) {
        const rec = records.find((r) => r.id === id)!;
        rec.status = "FAILED";
        rec.attempts = attempts;
        rec.lastError = lastError;
        rec.nextRetryAt = nextRetryAt;
      },
      async findRetryable(now) {
        return records.filter(
          (r) => r.status === "FAILED" && r.attempts < 3 && r.nextRetryAt && r.nextRetryAt <= now
        );
      }
    };

    const t0 = new Date("2026-12-14T10:00:00Z");
    const firstOk = await sendAndLogTelegramMessage(
      client,
      { userId: "u1", chatId: "101", kind: "INVITE", referenceId: "inv-1", text: "Привет!" },
      deliveryStore,
      t0
    );
    assert.equal(firstOk, false);
    assert.equal(records[0].status, "FAILED");
    assert.equal(records[0].attempts, 1);

    shouldFail = false;
    const t1 = new Date("2026-12-14T10:06:00Z");
    const retryRes = await retryFailedDeliveries(client, deliveryStore, t1);
    assert.deepEqual(retryRes, { retried: 1, succeeded: 1 });
    assert.equal(records[0].status, "SENT");
    assert.equal(records[0].attempts, 2);
    assert.deepEqual(sent, ["Привет!"]);
  });
});

describe("Unanswered invite reminders", () => {
  it("sends reminder with inline buttons once for stale pending invite", async () => {
    const { client, sent } = createMockClient();
    const sentLogs = new Set<string>();
    const deliveryStore: DeliveryLogStore = {
      async createLog(data) {
        return {
          id: "log-1",
          userId: data.userId ?? null,
          chatId: data.chatId,
          kind: data.kind,
          referenceId: data.referenceId ?? null,
          payload: data.payload,
          optionsJson: data.optionsJson ?? null,
          status: "PENDING",
          attempts: 0
        };
      },
      async markSent() {
        sentLogs.add("inv-stale");
      },
      async markFailed() {},
      async findRetryable() {
        return [];
      }
    };

    const inviteReminderStore: InviteReminderStore = {
      async findStalePendingInvites() {
        return [
          {
            inviteId: "inv-stale",
            userId: "u1",
            telegramChatId: "101",
            projectTitle: "AI Tutor",
            roleTitle: "Backend",
            hoursPerWeek: 12
          }
        ];
      },
      async wasInviteReminderSentRecently(inviteId) {
        return sentLogs.has(inviteId);
      }
    };

    const first = await processUnansweredInviteReminders(client, inviteReminderStore, deliveryStore);
    assert.equal(first, 1);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].options?.reply_markup?.inline_keyboard[0][0].callback_data, "invite:accept:inv-stale");

    const second = await processUnansweredInviteReminders(client, inviteReminderStore, deliveryStore);
    assert.equal(second, 0);
    assert.equal(sent.length, 1);
  });
});
