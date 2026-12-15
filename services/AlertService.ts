import { IntegrationLogRepository } from "@/repositories/IntegrationLogRepository";
import { isStaging } from "@/shared/features";
import { createLogger } from "@/shared/logger";

const logger = createLogger("AlertService");

/**
 * Сповіщення в Telegram для власника/менеджера.
 * Потрібні змінні середовища TELEGRAM_ALERT_BOT_TOKEN і TELEGRAM_ALERT_CHAT_ID;
 * якщо їх немає — сповіщення лише пишеться в лог (сайт працює як раніше).
 */
/** Паузи між повторами відправки в Telegram (мережевий збій, 429, 5xx). */
export const TELEGRAM_RETRY_DELAYS_MS = [1500, 4000];

/** Чи варто повторити відправку: мережевий збій, перевищення ліміту або помилка сервера Telegram. */
export function isRetryableTelegramFailure(status: number | null): boolean {
  return status === null || status === 429 || status >= 500;
}

/** Код мережевої помилки (ENOTFOUND, ETIMEDOUT, ECONNRESET…) — для діагностики «fetch failed». */
function networkErrorCode(error: unknown): string {
  const cause = (error as { cause?: { code?: string; message?: string } })?.cause;
  return cause?.code || cause?.message || (error instanceof Error ? error.name : "unknown");
}

export async function sendTelegramAlert(text: string, options: { html?: boolean } = {}): Promise<boolean> {
  const token = (process.env.TELEGRAM_ALERT_BOT_TOKEN || "").trim();
  const chatId = (process.env.TELEGRAM_ALERT_CHAT_ID || "").trim();
  const message = isStaging ? `[ТЕСТОВИЙ САЙТ]\n${text}` : text;

  if (!token || !chatId) {
    logger.warn("Telegram alert skipped: TELEGRAM_ALERT_BOT_TOKEN / TELEGRAM_ALERT_CHAT_ID not set", { message });
    return false;
  }

  for (let attempt = 0; ; attempt++) {
    let status: number | null = null;
    try {
      const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: chatId,
          text: message,
          disable_web_page_preview: true,
          ...(options.html ? { parse_mode: "HTML" } : {}),
        }),
        signal: AbortSignal.timeout(10000),
      });
      status = response.status;
      const responseText = await response.text();

      await IntegrationLogRepository.create({
        integration: "telegram",
        direction: "outbound",
        method: "POST",
        endpoint: "/sendMessage",
        requestBody: message.substring(0, 4000),
        responseStatus: response.status,
        responseBody: responseText.substring(0, 1000),
        errorMessage: response.ok ? undefined : `HTTP ${response.status}: ${responseText.substring(0, 300)}`,
        retryCount: attempt,
      }).catch(() => {});

      if (response.ok) return true;
      logger.error("Telegram alert failed", { status: response.status, attempt, response: responseText.substring(0, 300) });
    } catch (error) {
      logger.error("Telegram alert failed", { error: error instanceof Error ? error.message : String(error), code: networkErrorCode(error), attempt });
    }

    if (attempt >= TELEGRAM_RETRY_DELAYS_MS.length || !isRetryableTelegramFailure(status)) return false;
    await new Promise((r) => setTimeout(r, TELEGRAM_RETRY_DELAYS_MS[attempt]));
  }
}

/** Синхронізація замовлення з KeyCRM остаточно не вдалась (автоматичні повтори вичерпано). */
export async function notifyCrmSyncFailed(params: {
  orderId: string;
  orderNumber: string;
  keycrmOrderId: string | null;
  reason: string;
  attempts: number;
}): Promise<boolean> {
  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "").trim().replace(/\/+$/, "");
  const lines = [
    `⚠️ Замовлення ${params.orderNumber} не синхронізовано з KeyCRM`,
    params.keycrmOrderId
      ? `У KeyCRM: #${params.keycrmOrderId} (є, але з проблемою оплати)`
      : "У KeyCRM: замовлення НЕ створено",
    `Що не так: ${params.reason.substring(0, 500)}`,
    `Автоматичних спроб: ${params.attempts}`,
  ];
  if (siteUrl) lines.push(`Адмінка: ${siteUrl}/admin/orders/${params.orderId}`);
  return sendTelegramAlert(lines.join("\n"));
}
