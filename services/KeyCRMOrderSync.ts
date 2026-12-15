/**
 * Синхронізація замовлення з KeyCRM на сайт: статус, ТТН і доставка, оплата, дані клієнта.
 * Викликається з вебхука KeyCRM і з періодичної звірки (instrumentation.ts).
 * У KeyCRM нічого не пише — лише GET замовлення.
 */
import { prisma } from "@/shared/db";
import { createLogger } from "@/shared/logger";
import { getKeycrmStatusName, humanKeycrmStatusName, mapKeycrmToPublicStatusAsync, PUBLIC_STATUS_LABELS } from "@/shared/keycrm-status-map";
import { KEYCRM_DATA_HISTORY_SOURCE } from "@/shared/order-statuses";
import { isValidPhoneUA, normalizePhoneUA } from "@/shared/phone";
import { IntegrationLogRepository } from "@/repositories/IntegrationLogRepository";

const logger = createLogger("KeyCRM:OrderSync");
const ENDPOINT = "/api/webhooks/keycrm/order-status";

export type SyncSource = "webhook" | "pull";
export interface SnapshotResult {
  updated?: boolean;
  updatedFields?: string[];
  skipped?: boolean;
  reason?: string;
}

/** Періодична звірка: скільки замовлень за раз і як часто кожне. */
const PULL_BATCH = 20;
const PULL_ACTIVE_DAYS = 60;

/**
 * Дотягнути з KeyCRM активні замовлення (на випадок втраченого вебхука).
 * Першими — ті, що найдавніше звірялись.
 */
export async function pullActiveOrdersFromKeycrm(): Promise<{ processed: number; updated: number }> {
  const orders = await prisma.order.findMany({
    where: {
      keycrmOrderId: { not: null },
      status: { notIn: ["completed", "cancelled", "returned"] },
      createdAt: { gte: new Date(Date.now() - PULL_ACTIVE_DAYS * 24 * 60 * 60 * 1000) },
    },
    select: { id: true, keycrmOrderId: true },
    orderBy: [{ keycrmPulledAt: { sort: "asc", nulls: "first" } }, { createdAt: "desc" }],
    take: PULL_BATCH,
  });

  let updated = 0;
  for (const order of orders) {
    try {
      const result = await syncOrderSnapshot(order.keycrmOrderId!, "pull", {}, "pull");
      if (result.updated) updated++;
    } catch (error) {
      logger.error("pull: order sync failed", { orderId: order.id, error: error instanceof Error ? error.message : String(error) });
    }
    await prisma.order.update({ where: { id: order.id }, data: { keycrmPulledAt: new Date() } });
  }

  if (orders.length > 0) logger.info("pull: done", { processed: orders.length, updated });
  return { processed: orders.length, updated };
}

export async function syncOrderSnapshot(
  keycrmOrderId: string,
  eventName: string,
  context: Record<string, unknown>,
  source: SyncSource = "webhook"
): Promise<SnapshotResult> {
  let order = await prisma.order.findFirst({ where: { keycrmOrderId } });
  if (!order && source === "webhook") {
    // Вебхук на щойно створене замовлення може прийти раніше, ніж ми зберегли його ID
    await new Promise((resolve) => setTimeout(resolve, 3000));
    order = await prisma.order.findFirst({ where: { keycrmOrderId } });
  }
  if (!order) {
    logger.warn("Webhook: order not found locally", { keycrmOrderId, event: eventName });
    await IntegrationLogRepository.create({
      integration: "keycrm",
      direction: "inbound",
      method: "WEBHOOK",
      endpoint: ENDPOINT,
      entityType: "order",
      entityId: keycrmOrderId,
      errorMessage: "Order not found locally",
    });
    return { skipped: true, reason: "order_not_found" };
  }

  // Try to fetch full order from KeyCRM API (with cascading fallback)
  const keycrmOrder = await fetchKeycrmOrder(keycrmOrderId);
  // Періодична звірка без відповіді API нічого не змінює
  if (!keycrmOrder && source === "pull") return { skipped: true, reason: "api_failed" };

  // Build data source: API response if available, otherwise webhook context
  const dataSource = keycrmOrder || context;
  const sourceType = keycrmOrder ? "api" : "context";

  if (!keycrmOrder) {
    logger.info("Webhook: using context fallback (API fetch failed)", {
      keycrmOrderId,
      orderNumber: order.orderNumber,
      contextKeys: Object.keys(context),
    });
  }

  // Extract fields
  const extracted = extractOrderFields(dataSource);

  logger.info("Webhook: extracted fields", {
    orderId: order.id,
    orderNumber: order.orderNumber,
    event: eventName,
    source: sourceType,
    keycrmStatusId: extracted.statusId,
    keycrmStatusGroupId: extracted.statusGroupId,
    keycrmStatusName: extracted.statusName,
    trackingCode: extracted.trackingCode,
    deliveryStatusRaw: extracted.deliveryStatusRaw,
    keycrmPaymentStatus: extracted.paymentStatus,
    paymentsCount: extracted.paymentsCount,
    rawStatusType: extracted.debug.statusType,
    rawStatusKeys: extracted.debug.statusKeys,
    rawTrackingFields: extracted.debug.trackingFields,
  });

  // Sync each dimension independently
  const updateData: Record<string, unknown> = {};
  const historyEntries: Array<{ source: string; oldStatus: string; newStatus: string; message: string }> = [];

  await syncOrderStatus(extracted, order, updateData, historyEntries);
  syncDeliveryAndTracking(extracted, order, updateData, historyEntries);
  syncPaymentStatus(dataSource, order, updateData, historyEntries);
  syncCustomerData(dataSource, order, updateData, historyEntries);

  // Звідки зміна: вебхук KeyCRM чи періодична звірка
  if (source === "pull") {
    for (const entry of historyEntries) {
      if (entry.source === "keycrm_webhook") entry.source = "keycrm_cron";
    }
  }

  // Apply
  if (Object.keys(updateData).length > 0) {
    await prisma.order.update({ where: { id: order.id }, data: updateData });
  }
  for (const entry of historyEntries) {
    await prisma.orderStatusHistory.create({ data: { orderId: order.id, ...entry } });
  }

  await IntegrationLogRepository.create({
    integration: "keycrm",
    direction: "inbound",
    method: source === "pull" ? "PULL" : "WEBHOOK",
    endpoint: ENDPOINT,
    entityType: "order_sync",
    entityId: order.id,
    responseStatus: 200,
  });

  const updated = Object.keys(updateData).length > 0;
  logger.info(updated ? "Webhook: order synced" : "Webhook: no changes", {
    orderId: order.id,
    orderNumber: order.orderNumber,
    event: eventName,
    source: sourceType,
    updatedFields: Object.keys(updateData),
    historyCount: historyEntries.length,
  });

  return { updated, updatedFields: Object.keys(updateData) };
}

// ---------------------------------------------------------------------------
// Field extraction
// ---------------------------------------------------------------------------

interface ExtractedFields {
  statusId: number | undefined;
  statusGroupId: number | undefined;
  statusName: string;
  trackingCode: string | null;
  deliveryStatusRaw: string;
  paymentStatus: string;
  paymentsCount: number;
  debug: { statusType: string; statusKeys: string[]; trackingFields: string[]; };
}

function extractOrderFields(data: Record<string, unknown>): ExtractedFields {
  // --- Status ---
  let statusId: number | undefined;
  let statusName = "";
  const statusRaw = data.status;
  let statusType = typeof statusRaw;
  let statusKeys: string[] = [];

  if (statusRaw && typeof statusRaw === "object" && !Array.isArray(statusRaw)) {
    const obj = statusRaw as Record<string, unknown>;
    statusKeys = Object.keys(obj);
    statusName = String(obj.name || obj.title || obj.label || "");
    const rawId = obj.id;
    if (typeof rawId === "number" && rawId > 0) statusId = rawId;
    else if (typeof rawId === "string" && rawId) statusId = parseInt(rawId, 10) || undefined;
  } else if (typeof statusRaw === "string") {
    statusName = statusRaw;
    statusType = "string";
  } else if (typeof statusRaw === "number") {
    statusId = statusRaw;
    statusType = "number";
  }

  // Fallback top-level fields
  if (!statusName && data.status_name) statusName = String(data.status_name);
  if (!statusId && data.status_id) {
    const sid = data.status_id;
    statusId = typeof sid === "number" ? sid : parseInt(String(sid), 10) || undefined;
  }
  // status_group_id — separate from status_id, used as fallback mapping
  let statusGroupId: number | undefined;
  if (data.status_group_id) {
    const gid = data.status_group_id;
    statusGroupId = typeof gid === "number" ? gid : parseInt(String(gid), 10) || undefined;
  }
  if (!statusName && data.current_status) {
    const cs = data.current_status;
    if (typeof cs === "string") statusName = cs;
    else if (typeof cs === "object" && cs !== null) statusName = String((cs as Record<string, unknown>).name || "");
  }

  // --- Tracking ---
  // KeyCRM stores TTN inside shipping.shipment_payload array.
  // Top-level tracking_code/ttn fields do NOT exist in KeyCRM API.
  const trackingFields: string[] = [];
  let trackingCode: string | null = null;

  // 1. Try top-level fields (unlikely but safe)
  const trackingPaths: unknown[] = [
    data.tracking_code, data.ttn, data.tracking_number,
  ];

  // 2. Try shipping object direct fields
  const shipping = data.shipping as Record<string, unknown> | undefined;
  if (shipping && typeof shipping === "object") {
    trackingFields.push("shipping");
    trackingPaths.push(shipping.tracking_code, shipping.ttn, shipping.tracking_number);

    // 3. Parse shipment_payload — this is where KeyCRM stores TTN
    const shipmentPayload = shipping.shipment_payload;
    let shipments: Array<Record<string, unknown>> = [];

    if (Array.isArray(shipmentPayload)) {
      shipments = shipmentPayload as Array<Record<string, unknown>>;
    } else if (typeof shipmentPayload === "string" && shipmentPayload.startsWith("[")) {
      try { shipments = JSON.parse(shipmentPayload); } catch { /* not valid JSON */ }
    }

    if (shipments.length > 0) {
      trackingFields.push(`shipment_payload[${shipments.length}]`);
      for (const sp of shipments) {
        // Try all known TTN field names from Nova Poshta / KeyCRM
        trackingPaths.push(
          sp.tracking_code, sp.ttn, sp.tracking_number,
          sp.invoice_number, sp.declaration_number, sp.cargo_number,
          sp.document_number, sp.int_doc_number, sp.number,
        );
      }
    }
  }

  for (const val of trackingPaths) {
    if (val && typeof val === "string" && val.trim()) { trackingCode = val.trim(); break; }
  }

  // --- Delivery status ---
  let deliveryStatusRaw = "";
  // Check shipping.was_shipped flag
  if (shipping && shipping.was_shipped === true) {
    deliveryStatusRaw = "shipped";
  }
  // Try explicit status fields
  const dsPaths: unknown[] = [
    data.delivery_status, data.shipping_status,
  ];
  if (shipping) {
    // У відповіді KeyCRM статус доставки — shipping.shipping_status
    dsPaths.push((shipping as Record<string, unknown>).shipping_status, (shipping as Record<string, unknown>).status);
  }
  for (const val of dsPaths) {
    if (val && typeof val === "string" && val.trim()) { deliveryStatusRaw = val.trim(); break; }
  }

  // --- Payment ---
  const paymentStatus = String(data.payment_status || "");
  const payments = data.payments as Array<unknown> | undefined;
  const paymentsCount = Array.isArray(payments) ? payments.length : 0;

  return {
    statusId, statusGroupId, statusName, trackingCode, deliveryStatusRaw, paymentStatus, paymentsCount,
    debug: { statusType, statusKeys, trackingFields },
  };
}

// ---------------------------------------------------------------------------
// Sync: Order status
// ---------------------------------------------------------------------------

async function syncOrderStatus(
  extracted: ExtractedFields,
  order: { id: string; orderNumber: string; status: string; keycrmStatusName: string | null },
  updateData: Record<string, unknown>,
  historyEntries: Array<{ source: string; oldStatus: string; newStatus: string; message: string }>
) {
  const { statusId, statusGroupId } = extracted;
  // API замовлення віддає лише status_id — назву беремо з довідника статусів KeyCRM
  const statusName = humanKeycrmStatusName(extracted.statusName) || await getKeycrmStatusName(statusId);
  if (!statusName && !statusId && !statusGroupId) {
    logger.warn("syncOrderStatus: no status data at all", { orderId: order.id, orderNumber: order.orderNumber });
    return;
  }

  const newPublicStatus = await mapKeycrmToPublicStatusAsync(statusId, statusName, statusGroupId);
  const oldPublicStatus = order.status;

  logger.info("syncOrderStatus: mapping", {
    orderId: order.id,
    orderNumber: order.orderNumber,
    keycrmStatusId: statusId,
    keycrmStatusGroupId: statusGroupId,
    keycrmStatusName: statusName,
    mapped: newPublicStatus ?? "UNKNOWN",
    oldLocal: oldPublicStatus,
    willUpdate: newPublicStatus !== undefined && (oldPublicStatus !== newPublicStatus || order.keycrmStatusName !== statusName),
  });

  // If mapping returned undefined — unknown status_id, don't change order.status
  if (newPublicStatus === undefined) {
    logger.warn("syncOrderStatus: UNMAPPED status_id — add to KEYCRM_STATUS_ID_MAP in shared/keycrm-status-map.ts", {
      orderId: order.id,
      orderNumber: order.orderNumber,
      statusId,
      statusGroupId,
      statusName,
      action: "Status not changed. Add this status_id to the map.",
    });
    // Still save keycrmStatusId for diagnostics
    if (statusId) updateData.keycrmStatusId = statusId;
    return;
  }

  if (oldPublicStatus === newPublicStatus && order.keycrmStatusName === statusName) return;

  updateData.status = newPublicStatus;
  updateData.keycrmStatusId = statusId || null;
  updateData.keycrmStatusName = statusName;

  if (oldPublicStatus !== newPublicStatus) {
    historyEntries.push({
      source: "keycrm_webhook",
      oldStatus: oldPublicStatus,
      newStatus: newPublicStatus,
      message: `Статус змінено: ${PUBLIC_STATUS_LABELS[newPublicStatus] || statusName}${statusName ? ` (KeyCRM: ${statusName})` : ""}`,
    });
  }
}

// ---------------------------------------------------------------------------
// Sync: Delivery + Tracking
// ---------------------------------------------------------------------------

function mapDeliveryStatus(raw: string): string | null {
  if (!raw) return null;
  const lower = raw.toLowerCase();
  const rules: Array<{ keywords: string[]; status: string }> = [
    { keywords: ["доставлено", "отримано", "received", "delivered"], status: "delivered" },
    { keywords: ["прибуло", "очікує отримання", "arrived", "ready for pickup"], status: "arrived" },
    { keywords: ["у дорозі", "в дорозі", "in transit"], status: "in_transit" },
    { keywords: ["відправлен", "передано в доставку", "передано у доставку", "shipped"], status: "shipped" },
    { keywords: ["створена накладна", "створено накладну", "label created"], status: "shipped" },
    { keywords: ["повернення", "повертається", "returned"], status: "returned" },
    { keywords: ["проблема", "не доставлено", "problem", "issue"], status: "delivery_issue" },
    { keywords: ["готується", "preparing", "збирається"], status: "preparing" },
  ];
  for (const rule of rules) {
    if (rule.keywords.some((kw) => lower.includes(kw))) return rule.status;
  }
  return null;
}

const DELIVERY_ORDER = ["pending", "preparing", "shipped", "in_transit", "arrived", "delivered"];

function deliveryRank(status: string): number {
  const index = DELIVERY_ORDER.indexOf(status);
  return index === -1 ? 0 : index;
}

const DELIVERY_HISTORY_MAP: Record<string, string> = {
  preparing: "Замовлення готується до відправки",
  shipped: "Замовлення відправлено",
  in_transit: "Замовлення в дорозі",
  arrived: "Замовлення прибуло у відділення",
  delivered: "Замовлення доставлено",
  returned: "Замовлення повертається",
  delivery_issue: "Проблема з доставкою замовлення",
};

function syncDeliveryAndTracking(
  extracted: ExtractedFields,
  order: { id: string; orderNumber: string; deliveryStatus: string | null; trackingNumber: string | null; shippedAt: Date | null; deliveredAt: Date | null; status: string; keycrmStatusName: string | null },
  updateData: Record<string, unknown>,
  historyEntries: Array<{ source: string; oldStatus: string; newStatus: string; message: string }>
) {
  const effectiveStatus = (updateData.status as string) || order.status;
  const oldDelivery = order.deliveryStatus || "pending";
  const keycrmStatusName = (updateData.keycrmStatusName as string | undefined) ?? order.keycrmStatusName ?? "";

  // 1. Map delivery status from KeyCRM: поле доставки, інакше назва статусу («У дорозі», «Доставлено»)
  const mappedDelivery = mapDeliveryStatus(extracted.deliveryStatusRaw) || mapDeliveryStatus(keycrmStatusName);
  let newDelivery: string | null = null;
  if (mappedDelivery && mappedDelivery !== oldDelivery) newDelivery = mappedDelivery;

  // 2. Infer from order status
  if (!newDelivery) {
    if (effectiveStatus === "delivery" && oldDelivery === "pending") newDelivery = "shipped";
    if (effectiveStatus === "completed" && oldDelivery !== "delivered") newDelivery = "delivered";
  }

  // Статус доставки не знижуємо (напр. «Доставлено» → «Відправлено»); повернення/проблема — завжди
  if (newDelivery && !["returned", "delivery_issue"].includes(newDelivery) && !["returned", "delivery_issue"].includes(oldDelivery)
    && deliveryRank(newDelivery) <= deliveryRank(oldDelivery)) {
    newDelivery = null;
  }

  // 3. Tracking — NEVER null out existing TTN (API may just not include it)
  const { trackingCode } = extracted;
  let trackingChanged = false;
  if (trackingCode && trackingCode !== order.trackingNumber) {
    updateData.trackingNumber = trackingCode;
    trackingChanged = true;
    if (!newDelivery && (oldDelivery === "pending" || !order.deliveryStatus)) newDelivery = "shipped";
    logger.info("tracking extracted", { orderId: order.id, orderNumber: order.orderNumber, trackingCode, old: order.trackingNumber });
  }

  // 4. Apply delivery status
  if (newDelivery) {
    updateData.deliveryStatus = newDelivery;
    if (newDelivery === "shipped" && !order.shippedAt) updateData.shippedAt = new Date();
    if (newDelivery === "delivered" && !order.deliveredAt) updateData.deliveredAt = new Date();

    let message = DELIVERY_HISTORY_MAP[newDelivery] || `Статус доставки: ${newDelivery}`;
    if (trackingChanged && trackingCode && (newDelivery === "shipped" || newDelivery === "preparing")) {
      message = order.trackingNumber
        ? `Замовлення передано в доставку. ТТН змінено: ${order.trackingNumber} → ${trackingCode}`
        : `Замовлення передано в доставку. ТТН: ${trackingCode}`;
    }
    historyEntries.push({ source: "delivery", oldStatus: oldDelivery, newStatus: newDelivery, message });
  }

  // 5. Tracking-only history (no delivery status change)
  if (trackingChanged && !newDelivery) {
    if (!order.trackingNumber) {
      historyEntries.push({ source: "delivery", oldStatus: oldDelivery, newStatus: oldDelivery, message: `ТТН додано: ${trackingCode}` });
    } else {
      historyEntries.push({ source: "delivery", oldStatus: oldDelivery, newStatus: oldDelivery, message: `ТТН змінено: ${order.trackingNumber} → ${trackingCode}` });
    }
  }
}

// ---------------------------------------------------------------------------
// Sync: Payment status
// ---------------------------------------------------------------------------

function syncPaymentStatus(
  data: Record<string, unknown>,
  order: { id: string; orderNumber: string; paymentStatus: string; total: number; paymentMethod: string },
  updateData: Record<string, unknown>,
  historyEntries: Array<{ source: string; oldStatus: string; newStatus: string; message: string }>
) {
  const payments = data.payments as Array<Record<string, unknown>> | undefined;
  const keycrmPaymentStatus = String(data.payment_status || "");

  // Also support payments_total from context
  const paymentsTotal = data.payments_total !== undefined ? Number(data.payments_total) * 100 : 0;

  let paidAmount = 0;
  let canceledAmount = 0;
  let hasActivePayment = false;

  if (payments && Array.isArray(payments)) {
    for (const p of payments) {
      const status = String(p.status || "");
      const amount = Number(p.amount || 0) * 100;
      if (status === "paid" || status === "approved") { paidAmount += amount; hasActivePayment = true; }
      else if (status === "canceled" || status === "refunded") { canceledAmount += amount; }
    }
  }

  // Скасована оплата в KeyCRM — це повернення, лише якщо гроші справді були отримані
  // (на сайті оплату/аванс підтверджено). Скасований неоплачений рахунок — не повернення.
  const paymentReceived = ["paid", "partial_paid"].includes(order.paymentStatus);
  const paymentCanceled = (canceledAmount > 0 && !hasActivePayment) || keycrmPaymentStatus === "refunded";

  let newPaymentStatus: string | null = null;
  let message = "";

  if (paidAmount >= order.total) {
    newPaymentStatus = "paid";
    message = `Оплату отримано повністю: ${(paidAmount / 100).toFixed(0)} грн`;
  } else if (paidAmount > 0) {
    newPaymentStatus = "partial_paid";
    message = `Часткову оплату отримано: ${(paidAmount / 100).toFixed(0)} грн`;
  } else if (paymentCanceled && paymentReceived) {
    newPaymentStatus = "refunded";
    message = "Кошти повернено";
  } else if (paymentCanceled) {
    // Оплати не було: лише «очікує» → «платіж скасовано»; «не пройшла», «повернено», «скасовано» не чіпаємо
    if (["pending", "awaiting_prepayment", "cod_pending"].includes(order.paymentStatus)) {
      newPaymentStatus = "cancelled";
      message = "Платіж скасовано (оплати не було)";
    }
  } else if (keycrmPaymentStatus === "paid" || (paymentsTotal > 0 && paymentsTotal >= order.total / 100)) {
    newPaymentStatus = "paid";
    message = "Оплату отримано";
  } else if (keycrmPaymentStatus === "partially_paid" || (paymentsTotal > 0 && paymentsTotal < order.total / 100)) {
    newPaymentStatus = "partial_paid";
    message = "Часткову оплату отримано";
  } else if (keycrmPaymentStatus === "not_paid") {
    // Отриману оплату (підтверджену WayForPay) не знижуємо: KeyCRM міг ще не отримати оплату.
    // «Повернено»/«скасовано» теж не змінюємо (у т.ч. записані раніше — їх виправляють окремо).
    if (!["pending", "cod_pending", "awaiting_prepayment", "failed", "prepayment_failed", "paid", "partial_paid", "refunded", "cancelled"].includes(order.paymentStatus)) {
      newPaymentStatus = "pending";
      message = "Оплата очікується";
    }
  }

  if (newPaymentStatus && newPaymentStatus !== order.paymentStatus) {
    updateData.paymentStatus = newPaymentStatus;
    historyEntries.push({ source: "keycrm_webhook", oldStatus: order.paymentStatus, newStatus: newPaymentStatus, message });
  }
}

// ---------------------------------------------------------------------------
// KeyCRM API: fetch order with cascading fallback
// ---------------------------------------------------------------------------

async function fetchKeycrmOrder(keycrmOrderId: string): Promise<Record<string, unknown> | null> {
  const apiKey = process.env.KEYCRM_API_KEY;
  const baseUrl = (process.env.KEYCRM_BASE_URL || "https://openapi.keycrm.app/v1").trim().replace(/\/+$/, "");

  if (!apiKey) {
    logger.warn("Webhook: KEYCRM_API_KEY not set");
    return null;
  }

  // Cascading fallback: try includes from most to least, stop on first success
  // Valid includes: payments, shipping, expenses (others return 400)
  const attempts = [
    `${baseUrl}/order/${keycrmOrderId}?include=payments,shipping`,
    `${baseUrl}/order/${keycrmOrderId}?include=payments`,
    `${baseUrl}/order/${keycrmOrderId}`,
  ];

  for (const url of attempts) {
    try {
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
      });

      if (res.ok) {
        const data = await res.json();
        // Log shipping/TTN structure for diagnostics
        const shippingObj = data.shipping as Record<string, unknown> | undefined;
        let shipmentPayloadInfo: unknown = null;
        if (shippingObj) {
          const sp = shippingObj.shipment_payload;
          if (Array.isArray(sp) && sp.length > 0) {
            shipmentPayloadInfo = { count: sp.length, firstKeys: Object.keys(sp[0] as object), first: JSON.stringify(sp[0]).substring(0, 300) };
          } else if (typeof sp === "string" && sp.length > 2) {
            shipmentPayloadInfo = { type: "string", preview: sp.substring(0, 300) };
          } else {
            shipmentPayloadInfo = { type: typeof sp, length: Array.isArray(sp) ? sp.length : 0 };
          }
        }

        logger.info("Webhook: KeyCRM API OK", {
          keycrmOrderId,
          statusId: data.status_id,
          statusGroupId: data.status_group_id,
          paymentStatus: data.payment_status,
          paymentsCount: Array.isArray(data.payments) ? data.payments.length : 0,
          hasShipping: !!data.shipping,
          wasShipped: shippingObj?.was_shipped ?? null,
          shipmentPayload: shipmentPayloadInfo,
        });
        return data;
      }

      // Log the failure with response body for diagnostics
      const errorBody = await res.text().catch(() => "");
      logger.warn("Webhook: KeyCRM API attempt failed", {
        keycrmOrderId,
        httpStatus: res.status,
        url: url.replace(apiKey, "***"),
        responseBody: errorBody.substring(0, 500),
      });
    } catch (e) {
      logger.error("Webhook: KeyCRM API network error", {
        keycrmOrderId,
        error: e instanceof Error ? e.message : String(e),
      });
    }
  }

  logger.warn("Webhook: all KeyCRM API attempts failed, will use context fallback", { keycrmOrderId });
  return null;
}

// ---------------------------------------------------------------------------
// Sync: Customer data (менеджер змінив у KeyCRM телефон, ім'я, місто, відділення)
// ---------------------------------------------------------------------------

/**
 * Оновити дані замовлення з KeyCRM і записати в історію «було → стало» (лише для адмінки).
 * Порожні значення з KeyCRM ігноруються — нічого не затираємо.
 */
export function syncCustomerData(
  data: Record<string, unknown>,
  order: {
    id: string; orderNumber: string; customerPhone: string; customerName: string;
    recipientName?: string | null; recipientPhone?: string | null;
    deliveryCity: string | null; deliveryBranchName: string | null;
  },
  updateData: Record<string, unknown>,
  historyEntries: Array<{ source: string; oldStatus: string; newStatus: string; message: string }>
) {
  const shipping = data.shipping as Record<string, unknown> | undefined;
  if (!shipping || typeof shipping !== "object") return;
  const addressPayload = (shipping.address_payload || {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

  const changes: Array<{ field: string; label: string; from: string; to: string }> = [];

  // Отримувач у KeyCRM — це окремий отримувач замовлення, якщо він є, інакше покупець
  const phoneField = order.recipientPhone ? "recipientPhone" : "customerPhone";
  const currentPhone = order.recipientPhone || order.customerPhone;
  const nameField = order.recipientName ? "recipientName" : "customerName";
  const currentName = order.recipientName || order.customerName;

  // Телефон: порівнюємо в одному форматі (+380XXXXXXXXX), некоректний номер з KeyCRM не приймаємо
  const keycrmPhone = str(shipping.recipient_phone);
  if (keycrmPhone && isValidPhoneUA(keycrmPhone)) {
    const normalized = normalizePhoneUA(keycrmPhone);
    if (normalized !== normalizePhoneUA(currentPhone)) {
      changes.push({ field: phoneField, label: order.recipientPhone ? "телефон отримувача" : "телефон", from: currentPhone, to: normalized });
    }
  }

  const keycrmName = str(shipping.recipient_full_name);
  if (keycrmName && keycrmName !== currentName.trim()) {
    changes.push({ field: nameField, label: "ім'я отримувача", from: currentName, to: keycrmName });
  }

  const keycrmCity = str(shipping.shipping_address_city) || str(addressPayload.city_desc);
  if (keycrmCity && !sameCity(keycrmCity, order.deliveryCity || "")) {
    changes.push({ field: "deliveryCity", label: "місто", from: order.deliveryCity || "—", to: keycrmCity });
  }

  const keycrmBranch = str(shipping.shipping_receive_point) || str(addressPayload.warehouse_desc);
  if (keycrmBranch && !sameBranch(keycrmBranch, order.deliveryBranchName || "")) {
    changes.push({ field: "deliveryBranchName", label: "відділення", from: order.deliveryBranchName || "—", to: keycrmBranch });
  }

  for (const change of changes) {
    updateData[change.field] = change.to;
    historyEntries.push({
      source: KEYCRM_DATA_HISTORY_SOURCE,
      oldStatus: change.field,
      newStatus: change.field,
      message: `Змінено в KeyCRM — ${change.label}: ${change.from} → ${change.to}`,
    });
    logger.info("customer data changed in KeyCRM", { orderId: order.id, orderNumber: order.orderNumber, field: change.field });
  }
}

// ---------------------------------------------------------------------------
// Порівняння без урахування формату: «Харків» = «м. Харків» = «Харків (Харківська обл.)»
// ---------------------------------------------------------------------------

function normalizePlace(value: string): string {
  return value
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")                           // (Харківська обл.)
    .replace(/[.,:;"'«»’`ʼ]/g, " ")
    .replace(/(^|\s)(м|місто|смт|с|село|селище|г|город)(?=\s|$)/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Місто: лише назва до першої коми, без «м.», області в дужках і розділових знаків. */
export function sameCity(a: string, b: string): boolean {
  const city = (v: string) => normalizePlace(v.split(",")[0]);
  return city(a) === city(b);
}

/** Відділення/поштомат: однаковий тип і номер (№12) — те саме, навіть якщо адреса записана інакше. */
export function sameBranch(a: string, b: string): boolean {
  const parse = (v: string) => {
    const lower = v.toLowerCase();
    const number = lower.match(/(?:№|#|no\.?)\s*(\d+)/)?.[1];
    return { number, parcelLocker: lower.includes("поштомат"), normalized: normalizePlace(v) };
  };
  const x = parse(a);
  const y = parse(b);
  if (x.number && y.number) return x.number === y.number && x.parcelLocker === y.parcelLocker;
  return x.normalized === y.normalized;
}
