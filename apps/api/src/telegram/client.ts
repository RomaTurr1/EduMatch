import { env } from "../config/env.js";
import type { SendMessageOptions, TelegramApiClient, TelegramUpdate } from "./types.js";

export class HttpTelegramClient implements TelegramApiClient {
  private readonly baseUrl: string;

  constructor(token: string) {
    this.baseUrl = `https://api.telegram.org/bot${token}`;
  }

  private async call<T>(method: string, payload?: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
    const res = await fetch(`${this.baseUrl}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: payload ? JSON.stringify(payload) : undefined,
      signal
    });

    const data = (await res.json()) as { ok: boolean; result?: T; description?: string };
    if (!res.ok || !data.ok) {
      throw new Error(`Telegram API ${method} failed: ${data.description ?? res.statusText}`);
    }
    return data.result as T;
  }

  async sendMessage(chatId: string | number, text: string, options?: SendMessageOptions): Promise<void> {
    await this.call("sendMessage", {
      chat_id: chatId,
      text,
      ...options
    });
  }

  async editMessageText(
    chatId: string | number,
    messageId: number,
    text: string,
    options?: SendMessageOptions
  ): Promise<void> {
    await this.call("editMessageText", {
      chat_id: chatId,
      message_id: messageId,
      text,
      ...options
    });
  }

  async answerCallbackQuery(callbackQueryId: string, text?: string): Promise<void> {
    await this.call("answerCallbackQuery", {
      callback_query_id: callbackQueryId,
      ...(text ? { text } : {})
    });
  }

  async getUpdates(offset?: number, timeoutSeconds = 25): Promise<TelegramUpdate[]> {
    return this.call<TelegramUpdate[]>("getUpdates", {
      offset,
      timeout: timeoutSeconds,
      allowed_updates: ["message", "callback_query"]
    });
  }
}

let cachedClient: TelegramApiClient | null = null;

export function getTelegramClient(): TelegramApiClient | null {
  if (!env.TELEGRAM_BOT_TOKEN) return null;
  if (!cachedClient) {
    cachedClient = new HttpTelegramClient(env.TELEGRAM_BOT_TOKEN);
  }
  return cachedClient;
}
