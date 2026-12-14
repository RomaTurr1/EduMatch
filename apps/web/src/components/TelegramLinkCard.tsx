import { useEffect, useState } from "react";
import { api } from "../services/api";

type TelegramStatus = {
  linked: boolean;
  telegramUsername: string | null;
  notificationsEnabled: boolean;
  botUsername: string | null;
  linkCode: string | null;
  linkCodeExpiresAt: string | null;
  deepLink: string | null;
};

export function TelegramLinkCard() {
  const [status, setStatus] = useState<TelegramStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function loadStatus() {
    try {
      setError("");
      const data = await api<TelegramStatus>("/telegram/status");
      setStatus(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось загрузить статус Telegram");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadStatus();
  }, []);

  async function handleGenerateCode() {
    setBusy(true);
    setError("");
    try {
      await api("/telegram/link-code", { method: "POST" });
      await loadStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось создать код привязки");
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleNotifications(enabled: boolean) {
    setBusy(true);
    setError("");
    try {
      await api("/telegram/preferences", {
        method: "PATCH",
        body: JSON.stringify({ notificationsEnabled: enabled })
      });
      await loadStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось обновить настройки");
    } finally {
      setBusy(false);
    }
  }

  async function handleUnlink() {
    setBusy(true);
    setError("");
    try {
      await api("/telegram/link", { method: "DELETE" });
      await loadStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось отвязать Telegram");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel" style={{ marginTop: "1.5rem" }}>
      <h3>Telegram-бот приглашений и уведомлений</h3>
      <p className="muted">
        Привяжите Telegram, чтобы принимать или отклонять приглашения в проекты прямо в чате,
        просматривать проекты (/projects, /invites) и получать напоминания о дедлайнах.
      </p>

      {loading && <p className="muted">Загрузка статуса...</p>}
      {error && <p className="error">{error}</p>}

      {!loading && status && (
        <div style={{ display: "grid", gap: "0.75rem", marginTop: "0.75rem" }}>
          {status.linked ? (
            <>
              <div>
                <strong>Статус:</strong> привязан{" "}
                {status.telegramUsername ? `(@${status.telegramUsername})` : ""}
              </div>
              <label style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                <input
                  type="checkbox"
                  checked={status.notificationsEnabled}
                  disabled={busy}
                  onChange={(e) => void handleToggleNotifications(e.target.checked)}
                />
                Получать уведомления и напоминания о дедлайнах в Telegram
              </label>
              <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="secondary compact"
                  disabled={busy}
                  onClick={() => void handleUnlink()}
                >
                  Отвязать Telegram
                </button>
              </div>
            </>
          ) : (
            <>
              <div>
                <strong>Статус:</strong> не привязан
              </div>
              <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="primary compact"
                  disabled={busy}
                  onClick={() => void handleGenerateCode()}
                >
                  {status.linkCode ? "Обновить код привязки" : "Привязать Telegram"}
                </button>
                <button
                  type="button"
                  className="secondary compact"
                  disabled={busy}
                  onClick={() => void loadStatus()}
                >
                  Проверить статус
                </button>
              </div>

              {status.linkCode && (
                <div
                  style={{
                    padding: "0.75rem",
                    borderRadius: "8px",
                    background: "rgba(99, 102, 241, 0.08)",
                    display: "grid",
                    gap: "0.4rem"
                  }}
                >
                  <div>
                    Отправьте боту{" "}
                    {status.botUsername ? <strong>@{status.botUsername}</strong> : "EduMatch"} команду:
                  </div>
                  <code>/start {status.linkCode}</code>
                  {status.deepLink && (
                    <div>
                      <a href={status.deepLink} target="_blank" rel="noreferrer">
                        Открыть бота в Telegram →
                      </a>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
