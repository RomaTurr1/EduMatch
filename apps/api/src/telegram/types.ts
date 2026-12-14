export type InlineKeyboardButton = {
  text: string;
  callback_data?: string;
  url?: string;
};

export type ReplyMarkup = {
  inline_keyboard: InlineKeyboardButton[][];
};

export type TelegramUser = {
  id: number;
  username?: string;
  first_name?: string;
};

export type TelegramChat = {
  id: number;
  type: string;
};

export type TelegramMessage = {
  message_id: number;
  from?: TelegramUser;
  chat: TelegramChat;
  text?: string;
};

export type TelegramCallbackQuery = {
  id: string;
  from: TelegramUser;
  message?: TelegramMessage;
  data?: string;
};

export type TelegramUpdate = {
  update_id: number;
  message?: TelegramMessage;
  callback_query?: TelegramCallbackQuery;
};

export type SendMessageOptions = {
  reply_markup?: ReplyMarkup;
  parse_mode?: "HTML" | "Markdown";
};

export interface TelegramApiClient {
  sendMessage(chatId: string | number, text: string, options?: SendMessageOptions): Promise<void>;
  editMessageText(
    chatId: string | number,
    messageId: number,
    text: string,
    options?: SendMessageOptions
  ): Promise<void>;
  answerCallbackQuery(callbackQueryId: string, text?: string): Promise<void>;
  getUpdates(offset?: number, timeoutSeconds?: number): Promise<TelegramUpdate[]>;
}
