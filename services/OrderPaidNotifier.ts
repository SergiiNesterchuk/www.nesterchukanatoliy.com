/**
 * Повідомлення в Telegram-групу про успішно оплачені замовлення (аванс або повна оплата WayForPay).
 * Про невдалі оплати не пишемо. Одне повідомлення на замовлення (Order.paidNotifiedAt).
 * Ніколи не кидає помилок — оплата/оформлення не залежать від Telegram.
 */
import { prisma } from "@/shared/db";
import { createLogger } from "@/shared/logger";
import { formatPhoneUA } from "@/shared/phone";
import { sendTelegramAlert } from "@/services/AlertService";

const logger = createLogger("OrderPaidNotifier");

const PAID_STATUSES = ["paid", "partial_paid"];

interface PaidOrder {
  id: string;
  orderNumber: string;
  publicOrderNumber: string | null;
  customerName: string;
  customerPhone: string;
  recipientName?: string | null;
  recipientPhone?: string | null;
  keycrmOrderId: string | null;
  total: number;
  prepaymentAmount: number | null;
  paymentStatus: string;
  paymentPurpose: string | null;
  paymentMethod: string;
  deliveryMethod: string;
  deliveryCity: string | null;
  deliveryBranchName: string | null;
  deliveryAddress: string | null;
  items: Array<{ name: string; quantity: number; lineTotal: number }>;
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function uah(kopiyky: number): string {
  return `${new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 2 }).format(kopiyky / 100)} грн`;
}

function kyivTime(date: Date): string {
  return new Intl.DateTimeFormat("uk-UA", {
    timeZone: "Europe/Kyiv",
    day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
  }).format(date);
}

function isPrepayment(order: Pick<PaidOrder, "paymentStatus" | "paymentPurpose" | "paymentMethod">): boolean {
  if (order.paymentStatus === "paid") return false;
  return order.paymentStatus === "partial_paid" || order.paymentPurpose === "cod_prepayment" || order.paymentMethod.includes("cod");
}

/** Текст повідомлення (HTML для Telegram) у затвердженому форматі. */
export function formatPaidOrderMessage(
  order: PaidOrder,
  options: { paidAmount?: number; paidAt?: Date; label?: string } = {}
): string {
  const num = order.publicOrderNumber || order.orderNumber;
  const prepay = isPrepayment(order);
  const paidAmount = options.paidAmount ?? (prepay ? order.prepaymentAmount || 0 : order.total);
  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://nesterchukanatoliy.com").trim().replace(/\/+$/, "");

  const lines: string[] = [];
  if (options.label) lines.push(`<b>${escapeHtml(options.label)}</b>`);
  lines.push(prepay ? `✅ Аванс отримано · ${escapeHtml(num)}` : `💰 Оплачено повністю · ${escapeHtml(num)}`);
  lines.push(`👤 ${escapeHtml(order.customerName)}`);
  lines.push(`📞 ${escapeHtml(formatPhoneUA(order.customerPhone))}`);
  if (order.recipientName || order.recipientPhone) {
    const recipient = [order.recipientName, order.recipientPhone ? formatPhoneUA(order.recipientPhone) : null].filter(Boolean).join(", ");
    lines.push(`⚠️ Отримувач — інша людина: ${escapeHtml(recipient)}`);
  }
  lines.push(`🧾 Сайт: ${escapeHtml(num)}${order.keycrmOrderId ? ` · KeyCRM: ${escapeHtml(order.keycrmOrderId)}` : ""}`);
  for (const item of order.items) {
    lines.push(`🛒 ${escapeHtml(item.name)} × ${item.quantity} — ${uah(item.lineTotal)}`);
  }
  lines.push(`💰 Сума: ${uah(order.total)}`);
  if (prepay) {
    lines.push(`💳 Оплачено: ${uah(paidAmount)} (аванс WayForPay)`);
    lines.push(`📦 Наложка: ${uah(Math.max(order.total - paidAmount, 0))}`);
  } else {
    lines.push(`💳 Оплачено: ${uah(paidAmount)} (WayForPay)`);
  }
  const courier = order.deliveryMethod === "nova_poshta_courier";
  const place = courier ? order.deliveryAddress : order.deliveryBranchName;
  lines.push(["🚚 Нова пошта" + (courier ? " (кур'єр)" : ""), order.deliveryCity, place].filter(Boolean).map((p) => escapeHtml(String(p))).join(" · "));
  lines.push(`🕒 ${kyivTime(options.paidAt || new Date())} (Київ)`);
  lines.push(`🔗 <a href="${siteUrl}/admin/orders/${order.id}">Відкрити в адмінці</a>`);
  return lines.join("\n");
}

async function loadOrder(orderId: string): Promise<PaidOrder | null> {
  return prisma.order.findUnique({
    where: { id: orderId },
    select: {
      id: true, orderNumber: true, publicOrderNumber: true, customerName: true, customerPhone: true,
      recipientName: true, recipientPhone: true,
      keycrmOrderId: true, total: true, prepaymentAmount: true, paymentStatus: true, paymentPurpose: true,
      paymentMethod: true, deliveryMethod: true, deliveryCity: true, deliveryBranchName: true, deliveryAddress: true,
      items: { select: { name: true, quantity: true, lineTotal: true } },
    },
  });
}

/**
 * Надіслати повідомлення про оплату замовлення — один раз.
 * paidAmount — сума з колбеку оплати (копійки).
 */
export async function notifyOrderPaid(orderId: string, paidAmount?: number): Promise<void> {
  try {
    // Атомарно «забираємо» право надіслати: повторні вебхуки/ретраї побачать уже заповнене поле
    const claimed = await prisma.order.updateMany({
      where: { id: orderId, paidNotifiedAt: null, paymentStatus: { in: PAID_STATUSES } },
      data: { paidNotifiedAt: new Date() },
    });
    if (claimed.count === 0) return;

    const order = await loadOrder(orderId);
    if (!order) return;

    const sent = await sendTelegramAlert(formatPaidOrderMessage(order, { paidAmount }), { html: true });
    if (!sent) {
      // Не вдалось — знімаємо позначку, щоб замовлення потрапило в ручне «Оплачені за сьогодні»
      await prisma.order.update({ where: { id: orderId }, data: { paidNotifiedAt: null } });
      logger.warn("Paid order notification not sent", { orderId, orderNumber: order.orderNumber });
    }
  } catch (error) {
    logger.error("Paid order notification failed", { orderId, error: error instanceof Error ? error.message : String(error) });
  }
}

/** Скільки часу після оплати ще досилати сповіщення, яке не дійшло (щоб не слати старі). */
export const PAID_NOTIFY_RETRY_WINDOW_MS = 2 * 60 * 60 * 1000;

/**
 * Досилання сповіщень, що не дійшли (Telegram був недоступний): оплачені за останні 2 години
 * замовлення без позначки paidNotifiedAt. Запускається фоново (instrumentation.ts).
 */
export async function retryUnsentPaidNotifications(now = new Date()): Promise<number> {
  const since = new Date(now.getTime() - PAID_NOTIFY_RETRY_WINDOW_MS);
  const events = await prisma.paymentEvent.findMany({
    where: {
      eventType: "success",
      createdAt: { gte: since },
      order: { paidNotifiedAt: null, paymentStatus: { in: PAID_STATUSES } },
    },
    orderBy: { createdAt: "asc" },
    select: { orderId: true, amount: true },
  });
  const latest = new Map<string, number>();
  for (const e of events) latest.set(e.orderId, e.amount);
  for (const [orderId, amount] of latest) await notifyOrderPaid(orderId, amount);
  if (latest.size > 0) logger.info("Retried unsent paid notifications", { count: latest.size });
  return latest.size;
}

/** Початок поточної доби за Києвом (UTC Date). */
function startOfKyivDay(now = new Date()): Date {
  const kyivDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Kyiv" }).format(now); // YYYY-MM-DD
  const offsetName = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Kyiv", timeZoneName: "longOffset" })
    .formatToParts(now).find((p) => p.type === "timeZoneName")?.value || "GMT+02:00";
  const offset = offsetName.replace("GMT", "") || "+00:00";
  return new Date(`${kyivDate}T00:00:00${offset}`);
}

/**
 * Усі замовлення, оплачені (аванс або повністю) за сьогодні за Києвом, — у групу:
 * заголовок і по повідомленню на замовлення. Позначки paidNotifiedAt не змінює.
 */
export async function sendPaidOrdersDigest(): Promise<{ count: number; sent: number }> {
  const since = startOfKyivDay();
  const events = await prisma.paymentEvent.findMany({
    where: { eventType: "success", createdAt: { gte: since }, order: { paymentStatus: { in: PAID_STATUSES } } },
    select: { orderId: true, amount: true, createdAt: true },
    orderBy: { createdAt: "asc" },
  });

  // Перша успішна оплата кожного замовлення
  const firstByOrder = new Map<string, { amount: number; createdAt: Date }>();
  for (const e of events) {
    if (!firstByOrder.has(e.orderId)) firstByOrder.set(e.orderId, { amount: e.amount, createdAt: e.createdAt });
  }

  const header = firstByOrder.size > 0
    ? `📋 Оплачені замовлення за сьогодні (${kyivTime(since).split(",")[0]}): ${firstByOrder.size}`
    : `📋 За сьогодні (${kyivTime(since).split(",")[0]}) оплачених замовлень немає`;
  await sendTelegramAlert(header);

  let sent = 0;
  for (const [orderId, payment] of firstByOrder) {
    const order = await loadOrder(orderId);
    if (!order) continue;
    if (await sendTelegramAlert(formatPaidOrderMessage(order, { paidAmount: payment.amount, paidAt: payment.createdAt }), { html: true })) sent++;
  }
  return { count: firstByOrder.size, sent };
}
