/**
 * Customer-facing order status labels (Ukrainian).
 * 3 separate status dimensions: order, payment, delivery.
 */
import { PUBLIC_STATUS_LABELS, mapKeycrmToPublicStatus, getPublicStatusLabel } from "./keycrm-status-map";

// ---------------------------------------------------------------------------
// 1. Order status (6 global from KeyCRM mapping + legacy)
// ---------------------------------------------------------------------------

export const ORDER_STATUS_LABELS: Record<string, string> = {
  ...PUBLIC_STATUS_LABELS,
  // Legacy statuses (backward compat for old orders)
  confirmed: "Підтверджено",
  processing: "В обробці",
  paid: "Оплачено",
  shipped: "Відправлено",
  delivered: "Доставлено",
  returned: "Повернено",
};

// ---------------------------------------------------------------------------
// 2. Payment status — customer-facing, clear distinction between
//    failed (before charge) vs refunded/cancelled (after charge)
// ---------------------------------------------------------------------------

export const PAYMENT_STATUS_LABELS: Record<string, string> = {
  pending: "Очікує оплати",
  awaiting_prepayment: "Очікує авансу",
  partial_paid: "Аванс отримано",
  cod_pending: "Оплата при отриманні",
  paid: "Оплачено",
  failed: "Оплата не пройшла",
  prepayment_failed: "Аванс не пройшов",
  refunded: "Кошти повернено",
  cancelled: "Платіж скасовано",
};

// ---------------------------------------------------------------------------
// 3. Delivery status
// ---------------------------------------------------------------------------

export const DELIVERY_STATUS_LABELS: Record<string, string> = {
  none: "—",
  awaiting_payment: "Після оплати",
  pending: "Очікує відправки",
  preparing: "Готується до відправки",
  shipped: "Відправлено",
  in_transit: "В дорозі",
  arrived: "Прибуло у відділення",
  delivered: "Доставлено",
  returned: "Повернення",
  delivery_issue: "Проблема з доставкою",
};

// ---------------------------------------------------------------------------
// Що бачить клієнт. Правило магазину: без оплати не відправляємо — поки оплату
// або аванс не отримано, клієнт бачить «Очікує оплати», ніколи не статус відправки.
// ---------------------------------------------------------------------------

export const PAYMENT_RECEIVED_STATUSES = ["paid", "partial_paid"];

export function isPaymentReceived(paymentStatus: string): boolean {
  return PAYMENT_RECEIVED_STATUSES.includes(paymentStatus);
}

/** Статус замовлення для клієнта (сторінка статусу, кабінет). */
export function customerOrderStatus(order: { status: string; paymentStatus: string }): string {
  if (order.status === "cancelled" || order.status === "completed") return order.status;
  if (!isPaymentReceived(order.paymentStatus)) return "awaiting_payment";
  // Оплату отримано, а KeyCRM ще не змінив статус — для клієнта замовлення прийняте
  if (order.status === "awaiting_payment") return "approval";
  return order.status;
}

/** ТТН для клієнта: до оплати не показуємо (без оплати не відправляємо). */
export function customerTrackingNumber(order: { status: string; paymentStatus: string; trackingNumber: string | null }): string | null {
  if (order.status !== "completed" && !isPaymentReceived(order.paymentStatus)) return null;
  return order.trackingNumber;
}

/** Статус доставки для клієнта: до оплати — «Після оплати». */
export function customerDeliveryStatus(order: { status: string; paymentStatus: string; deliveryStatus: string | null }): string {
  // Скасоване замовлення: реальний стан посилки, якщо її відправляли, інакше доставки немає («—»)
  if (order.status === "cancelled") {
    const moved = ["shipped", "in_transit", "arrived", "delivered", "returned", "delivery_issue"].includes(order.deliveryStatus || "");
    return moved ? order.deliveryStatus! : "none";
  }
  if (order.status !== "completed" && !isPaymentReceived(order.paymentStatus)) return "awaiting_payment";
  return order.deliveryStatus || "pending";
}

/** Джерело історії зі змінами даних замовлення в KeyCRM — лише для адмінки. */
export const KEYCRM_DATA_HISTORY_SOURCE = "keycrm_data";

/** Історія для клієнта: без внутрішніх змін даних і без подій доставки до оплати. */
export function customerVisibleHistory<T extends { source: string; newStatus: string }>(
  entries: T[],
  order: { paymentStatus: string }
): T[] {
  const paid = isPaymentReceived(order.paymentStatus);
  return entries.filter((h) => {
    if (h.source === KEYCRM_DATA_HISTORY_SOURCE) return false;
    if (!paid && h.source === "delivery") return false;
    return true;
  });
}

// ---------------------------------------------------------------------------
// History event labels — for rendering OrderStatusHistory
// ---------------------------------------------------------------------------

/** Convert a history entry into a human-readable message for customers */
export function formatHistoryMessage(entry: {
  source: string;
  oldStatus?: string | null;
  newStatus: string;
  message?: string | null;
}): string {
  const { source, newStatus, message } = entry;

  // Payment events
  if (source === "payment" || source === "payment_callback") {
    return PAYMENT_HISTORY_LABELS[newStatus] || message || PAYMENT_STATUS_LABELS[newStatus] || newStatus;
  }

  // KeyCRM / cron: зміни оплати підписуємо так само, як статус оплати
  if ((source === "keycrm_webhook" || source === "keycrm_cron") && isKeycrmPaymentEntry(newStatus, message)) {
    return PAYMENT_HISTORY_LABELS[newStatus] || PAYMENT_STATUS_LABELS[newStatus] || withCurrentWording(message) || newStatus;
  }

  // KeyCRM / cron status changes
  if (source === "keycrm_webhook" || source === "keycrm_cron") {
    const label = ORDER_STATUS_LABELS[newStatus];
    if (label) return `Статус змінено: ${label}`;
    return message || newStatus;
  }

  // Delivery events (зміна лише ТТН — статус доставки той самий — показуємо текст запису)
  if (source === "delivery" && entry.oldStatus === newStatus && message) return message;
  if (source === "delivery") {
    return DELIVERY_HISTORY_LABELS[newStatus] || message || DELIVERY_STATUS_LABELS[newStatus] || newStatus;
  }

  // Local / checkout events — use message directly
  if (message) return withCurrentWording(message);

  // Fallback: try order status label
  return ORDER_STATUS_LABELS[newStatus] || PAYMENT_STATUS_LABELS[newStatus] || newStatus;
}

/** Запис історії KeyCRM про оплату (а не про статус замовлення). */
function isKeycrmPaymentEntry(newStatus: string, message?: string | null): boolean {
  if (newStatus === "cancelled") return (message || "").startsWith("Платіж");
  return newStatus in PAYMENT_STATUS_LABELS && !(newStatus in PUBLIC_STATUS_LABELS);
}

/** Старі записи історії: «передплата» → «аванс» (так названо скрізь із травня 2026). */
function withCurrentWording(message?: string | null): string {
  return (message || "")
    .replace(/Передплат(а|и|у|ою)/g, (_m, end: string) => ({ а: "Аванс", и: "Авансу", у: "Аванс", ою: "Авансом" }[end] || "Аванс"))
    .replace(/передплат(а|и|у|ою)/g, (_m, end: string) => ({ а: "аванс", и: "авансу", у: "аванс", ою: "авансом" }[end] || "аванс"));
}

const PAYMENT_HISTORY_LABELS: Record<string, string> = {
  pending: "Очікує оплати",
  awaiting_prepayment: "Очікує авансу",
  paid: "Замовлення оплачено",
  partial_paid: "Аванс отримано",
  failed: "Оплата не пройшла",
  prepayment_failed: "Аванс не пройшов",
  refunded: "Кошти повернено",
  cancelled: "Платіж скасовано",
  cod_pending: "Оплата при отриманні",
};

const DELIVERY_HISTORY_LABELS: Record<string, string> = {
  shipped: "Замовлення відправлено",
  in_transit: "Замовлення в дорозі",
  arrived: "Замовлення прибуло у відділення",
  delivered: "Замовлення доставлено",
  returned: "Замовлення повертається",
  delivery_issue: "Проблема з доставкою",
};

// ---------------------------------------------------------------------------
// Accessor functions
// ---------------------------------------------------------------------------

/** @deprecated Use mapKeycrmToPublicStatus from keycrm-status-map instead */
export const mapKeycrmStatus = (keycrmStatusName: string): string => {
  return mapKeycrmToPublicStatus(undefined, keycrmStatusName) || "new";
};

export function getStatusLabel(status: string): string {
  return ORDER_STATUS_LABELS[status] || getPublicStatusLabel(status);
}

export function getPaymentLabel(status: string): string {
  return PAYMENT_STATUS_LABELS[status] || status;
}

export function getDeliveryLabel(status: string | null): string {
  if (!status) return "Очікує відправки";
  return DELIVERY_STATUS_LABELS[status] || status;
}
