import { prisma } from "../config/prisma.js";
import type { SendMessageOptions, TelegramApiClient } from "./types.js";

const MAX_ATTEMPTS = 3;
const BASE_RETRY_DELAY_MS = 5 * 60 * 1000;

export type DeliveryLogRecord = {
  id: string;
  userId: string | null;
  chatId: string;
  kind: string;
  referenceId: string | null;
  payload: string;
  optionsJson: string | null;
  status: string;
  attempts: number;
};

export interface DeliveryLogStore {
  createLog(data: {
    userId?: string | null;
    chatId: string;
    kind: string;
    referenceId?: string | null;
    payload: string;
    optionsJson?: string | null;
  }): Promise<DeliveryLogRecord>;
  markSent(id: string, attempts: number, sentAt: Date): Promise<void>;
  markFailed(id: string, attempts: number, lastError: string, nextRetryAt: Date | null): Promise<void>;
  findRetryable(now: Date): Promise<DeliveryLogRecord[]>;
}

export function createPrismaDeliveryStore(): DeliveryLogStore {
  return {
    async createLog(data) {
      return prisma.telegramDeliveryLog.create({
        data: {
          userId: data.userId ?? null,
          chatId: data.chatId,
          kind: data.kind,
          referenceId: data.referenceId ?? null,
          payload: data.payload,
          optionsJson: data.optionsJson ?? null,
          status: "PENDING",
          attempts: 0
        }
      });
    },

    async markSent(id, attempts, sentAt) {
      await prisma.telegramDeliveryLog.update({
        where: { id },
        data: {
          status: "SENT",
          attempts,
          sentAt,
          nextRetryAt: null,
          lastError: null
        }
      });
    },

    async markFailed(id, attempts, lastError, nextRetryAt) {
      await prisma.telegramDeliveryLog.update({
        where: { id },
        data: {
          status: "FAILED",
          attempts,
          lastError,
          nextRetryAt
        }
      });
    },

    async findRetryable(now) {
      return prisma.telegramDeliveryLog.findMany({
        where: {
          status: "FAILED",
          attempts: { lt: MAX_ATTEMPTS },
          nextRetryAt: { lte: now }
        },
        orderBy: { nextRetryAt: "asc" },
        take: 25
      });
    }
  };
}

export async function sendAndLogTelegramMessage(
  client: TelegramApiClient,
  input: {
    userId?: string | null;
    chatId: string;
    kind: string;
    referenceId?: string | null;
    text: string;
    options?: SendMessageOptions;
  },
  store: DeliveryLogStore = createPrismaDeliveryStore(),
  now: Date = new Date()
): Promise<boolean> {
  const optionsJson = input.options ? JSON.stringify(input.options) : null;
  const log = await store.createLog({
    userId: input.userId,
    chatId: input.chatId,
    kind: input.kind,
    referenceId: input.referenceId,
    payload: input.text,
    optionsJson
  });

  try {
    await client.sendMessage(input.chatId, input.text, input.options);
    await store.markSent(log.id, 1, now);
    return true;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const nextRetryAt = new Date(now.getTime() + BASE_RETRY_DELAY_MS);
    await store.markFailed(log.id, 1, message, nextRetryAt);
    return false;
  }
}

export async function retryFailedDeliveries(
  client: TelegramApiClient,
  store: DeliveryLogStore = createPrismaDeliveryStore(),
  now: Date = new Date()
): Promise<{ retried: number; succeeded: number }> {
  const logs = await store.findRetryable(now);
  let succeeded = 0;

  for (const log of logs) {
    const nextAttempt = log.attempts + 1;
    const options = log.optionsJson ? (JSON.parse(log.optionsJson) as SendMessageOptions) : undefined;
    try {
      await client.sendMessage(log.chatId, log.payload, options);
      await store.markSent(log.id, nextAttempt, now);
      succeeded++;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const nextRetryAt =
        nextAttempt < MAX_ATTEMPTS
          ? new Date(now.getTime() + nextAttempt * BASE_RETRY_DELAY_MS)
          : null;
      await store.markFailed(log.id, nextAttempt, message, nextRetryAt);
    }
  }

  return { retried: logs.length, succeeded };
}
