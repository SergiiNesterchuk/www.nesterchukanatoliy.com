/**
 * Next.js викликає register() один раз при старті сервера.
 * Тут запускаються фонові задачі KeyCRM — без окремого cron-сервісу:
 *  - повтор відправки замовлень у KeyCRM (кожні 2 хв);
 *  - звірка активних замовлень з KeyCRM на сайт: статус, ТТН, оплата, дані (кожні 10 хв, лише читання).
 */
const CRM_RETRY_INTERVAL_MS = 2 * 60 * 1000;
const CRM_PULL_INTERVAL_MS = 10 * 60 * 1000;

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.CRM_SYNC_ENABLED === "false" || !process.env.KEYCRM_API_KEY) return;

  const { KeyCRMService } = await import("@/services/KeyCRMService");
  const { createLogger } = await import("@/shared/logger");
  const logger = createLogger("CrmRetryWorker");

  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await KeyCRMService.processPendingSyncs();
    } catch (error) {
      logger.error("CRM retry tick failed", { error: error instanceof Error ? error.message : String(error) });
    } finally {
      running = false;
    }
  };

  setInterval(tick, CRM_RETRY_INTERVAL_MS).unref();
  logger.info("CRM retry worker started", { intervalMs: CRM_RETRY_INTERVAL_MS });

  if (process.env.KEYCRM_STATUS_SYNC_ENABLED === "false") return;
  const { pullActiveOrdersFromKeycrm } = await import("@/services/KeyCRMOrderSync");
  let pulling = false;
  const pullTick = async () => {
    if (pulling) return;
    pulling = true;
    try {
      await pullActiveOrdersFromKeycrm();
    } catch (error) {
      logger.error("KeyCRM pull tick failed", { error: error instanceof Error ? error.message : String(error) });
    } finally {
      pulling = false;
    }
  };
  setInterval(pullTick, CRM_PULL_INTERVAL_MS).unref();
  logger.info("KeyCRM pull worker started", { intervalMs: CRM_PULL_INTERVAL_MS });
}
