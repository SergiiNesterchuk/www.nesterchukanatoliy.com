import { NextRequest, NextResponse } from "next/server";
import { createLogger } from "@/shared/logger";
import { IntegrationLogRepository } from "@/repositories/IntegrationLogRepository";
import { syncOrderSnapshot } from "@/services/KeyCRMOrderSync";

const logger = createLogger("KeyCRM:Webhook");
const ENDPOINT = "/api/webhooks/keycrm/order-status";

export async function POST(request: NextRequest) {
  const secret =
    request.nextUrl.searchParams.get("secret") ||
    request.headers.get("x-webhook-secret");
  const expectedSecret = process.env.KEYCRM_WEBHOOK_SECRET || process.env.CRON_SECRET;

  if (!expectedSecret || secret !== expectedSecret) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let payload: Record<string, unknown>;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ status: "ok", skipped: true, reason: "invalid_json" });
  }

  try {
    const eventName = String(payload.event || "");
    const context = (payload.context || payload) as Record<string, unknown>;
    const keycrmOrderId = String(context?.id || context?.order_id || context?.model_id || payload.id || payload.order_id || "");

    logger.info("Webhook received", {
      event: eventName,
      keycrmOrderId,
      contextKeys: context ? Object.keys(context) : [],
    });

    await IntegrationLogRepository.create({
      integration: "keycrm",
      direction: "inbound",
      method: "WEBHOOK",
      endpoint: ENDPOINT,
      entityType: "webhook_raw",
      entityId: keycrmOrderId || undefined,
      responseStatus: 200,
      requestBody: JSON.stringify(payload).substring(0, 4000),
    });

    if (!keycrmOrderId) {
      logger.warn("Webhook: no order ID found", { event: eventName });
      return NextResponse.json({ status: "ok", skipped: true, reason: "no_order_id" });
    }

    const result = await syncOrderSnapshot(keycrmOrderId, eventName, context, "webhook");
    return NextResponse.json({ status: "ok", ...result });
  } catch (error) {
    logger.error("Webhook processing error", {
      error: error instanceof Error ? error.message : String(error),
    });
    await IntegrationLogRepository.create({
      integration: "keycrm",
      direction: "inbound",
      method: "WEBHOOK",
      endpoint: ENDPOINT,
      entityType: "error",
      errorMessage: error instanceof Error ? error.message : String(error),
      requestBody: JSON.stringify(payload).substring(0, 4000),
    });
    return NextResponse.json({ status: "ok", error: true });
  }
}
