import { env } from "../config/env.js";
import { createPrismaBotStore, handleTelegramUpdate } from "./botHandlers.js";
import { getTelegramClient } from "./client.js";
import { createPrismaDeadlineStore, processDeadlineReminders } from "./deadlineReminders.js";
import { createPrismaDeliveryStore, retryFailedDeliveries } from "./deliveryService.js";
import { createPrismaInviteReminderStore, processUnansweredInviteReminders } from "./inviteReminders.js";

export type BotRunnerHandle = {
  stop: () => void;
};

export function startTelegramBot(): BotRunnerHandle | null {
  const client = getTelegramClient();
  if (!client) {
    console.log("Telegram bot disabled (TELEGRAM_BOT_TOKEN is not set)");
    return null;
  }

  const store = createPrismaBotStore();
  const deadlineStore = createPrismaDeadlineStore();
  const deliveryStore = createPrismaDeliveryStore();
  const inviteReminderStore = createPrismaInviteReminderStore();
  let stopped = false;
  let offset: number | undefined;

  async function runScheduledJobs() {
    if (!client) return;
    await retryFailedDeliveries(client, deliveryStore);
    await processDeadlineReminders(client, deadlineStore, new Date(), deliveryStore);
    await processUnansweredInviteReminders(client, inviteReminderStore, deliveryStore);
  }

  async function pollLoop() {
    while (!stopped) {
      try {
        const updates = await client!.getUpdates(offset, 25);
        for (const update of updates) {
          offset = update.update_id + 1;
          try {
            await handleTelegramUpdate(update, client!, store);
          } catch (err) {
            console.error("Error handling Telegram update:", err);
          }
        }
      } catch (err) {
        if (stopped) break;
        console.error("Telegram polling error:", err);
        await new Promise((resolve) => setTimeout(resolve, 3000));
      }
    }
  }

  void pollLoop();
  void runScheduledJobs().catch((err) => {
    console.error("Initial Telegram scheduled jobs failed:", err);
  });

  const reminderTimer = setInterval(() => {
    if (stopped) return;
    void runScheduledJobs().catch((err) => {
      console.error("Scheduled Telegram jobs failed:", err);
    });
  }, env.TELEGRAM_REMINDER_INTERVAL_MS);

  console.log(
    `Telegram bot polling started${env.TELEGRAM_BOT_USERNAME ? ` (@${env.TELEGRAM_BOT_USERNAME})` : ""}`
  );

  return {
    stop: () => {
      stopped = true;
      clearInterval(reminderTimer);
    }
  };
}
