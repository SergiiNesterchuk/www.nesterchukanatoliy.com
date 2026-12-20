/**
 * Сповіщення в Telegram-групу: клієнт оплатив на сайті, а в KeyCRM оплати немає (або замовлення там немає).
 * Мета — не втратити оплаченого клієнта. Нічого не зливає і не змінює ні на сайті, ні в KeyCRM:
 * лише читає і надсилає одне повідомлення на замовлення для кожного виду проблеми.
 *
 * Шукає схожих клієнтів з іншим номером (ім'я+прізвище, email, те саме відділення НП, схожий номер) —
 * клієнти не раз помилялись однією цифрою в телефоні.
 */
import { prisma } from "@/shared/db";
import { createLogger } from "@/shared/logger";
import { formatPhoneUA } from "@/shared/phone";
import { sendTelegramAlert } from "@/services/AlertService";
import { KeyCRMClient } from "@/integrations/keycrm/KeyCRMClient";
import { findContactMatches, sameFullName, type ContactCandidate, type ContactMatch } from "@/shared/payment-crm-rules";

const logger = createLogger("PaymentCrmAlert");

export type PaidOrderCrmProblemKind = "mismatch" | "manual" | "retries_exhausted";

const ALERT_INTEGRATION = "alert";
const ALERT_ENDPOINT = "telegram/paid-order-crm";

interface AlertOrder {
  id: string;
  orderNumber: string;
  publicOrderNumber: string | null;
  customerName: string;
  customerPhone: string;
  customerEmail: string | null;
  deliveryCity: string | null;
  deliveryBranchRef: string | null;
  deliveryBranchName: string | null;
  deliveryAddress: string | null;
  total: number;
  prepaymentAmount: number | null;
  paymentStatus: string;
  externalPaymentId: string | null;
  keycrmOrderId: string | null;
  keycrmSyncError: string | null;
  createdAt: Date;
}

function uah(kopiyky: number): string {
  return `${new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 2 }).format(kopiyky / 100)} грн`;
}

function kyivTime(date: Date): string {
  return new Intl.DateTimeFormat("uk-UA", {
    timeZone: "Europe/Kyiv", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
  }).format(date);
}

function phone(value: string | null | undefined): string {
  return value ? formatPhoneUA(value) : "—";
}

/** Інші замовлення сайту, клієнти сайту і клієнти KeyCRM, схожі на покупця (лише читання). */
export async function collectContactCandidates(order: AlertOrder): Promise<{ candidates: ContactCandidate[]; phoneOwner: ContactCandidate | null }> {
  const candidates: ContactCandidate[] = [];
  const nameWords = order.customerName.split(/\s+/).map((w) => w.trim()).filter((w) => w.length >= 3).slice(0, 3);
  const email = order.customerEmail?.trim() || null;

  const or: Record<string, unknown>[] = [];
  if (email) or.push({ customerEmail: { equals: email, mode: "insensitive" } });
  if (order.deliveryBranchRef) or.push({ deliveryBranchRef: order.deliveryBranchRef });
  for (const w of nameWords) or.push({ customerName: { contains: w, mode: "insensitive" } });

  if (or.length > 0) {
    const siteOrders = await prisma.order.findMany({
      where: { id: { not: order.id }, OR: or },
      select: {
        orderNumber: true, publicOrderNumber: true, customerName: true, customerPhone: true, customerEmail: true,
        deliveryCity: true, deliveryBranchRef: true, deliveryBranchName: true,
      },
      orderBy: { createdAt: "desc" },
      take: 300,
    });
    for (const o of siteOrders) {
      candidates.push({
        source: `сайт ${o.publicOrderNumber || o.orderNumber}`,
        name: o.customerName, phone: o.customerPhone, email: o.customerEmail,
        city: o.deliveryCity, branchRef: o.deliveryBranchRef, branchName: o.deliveryBranchName,
      });
    }
  }

  // Клієнти сайту: для «схожого номера» потрібні всі номери (таблиця невелика)
  const customers = await prisma.customer.findMany({ select: { name: true, phoneNormalized: true, email: true } });
  for (const c of customers) candidates.push({ source: "клієнт сайту", name: c.name, phone: c.phoneNormalized, email: c.email });

  // KeyCRM уміє шукати клієнтів лише за телефоном і email
  let phoneOwner: ContactCandidate | null = null;
  if (process.env.KEYCRM_API_KEY && process.env.CRM_SYNC_ENABLED !== "false") {
    const client = new KeyCRMClient();
    type Buyer = { id: number; full_name?: string; phone?: string[] | string; email?: string[] | string; created_at?: string };
    const first = (v: string[] | string | undefined) => (Array.isArray(v) ? v[0] : v) || null;
    const search = async (filter: string, value: string): Promise<Buyer[]> => {
      try {
        const res = await client.request<{ data?: Buyer[] }>("GET", `/buyer?filter[${filter}]=${encodeURIComponent(value)}&limit=20`, undefined, "buyer");
        return res.data || [];
      } catch (error) {
        logger.warn("KeyCRM buyer search failed", { filter, error: error instanceof Error ? error.message : String(error) });
        return [];
      }
    };
    if (email) {
      for (const b of await search("buyer_email", email)) {
        candidates.push({ source: `KeyCRM клієнт #${b.id}`, name: b.full_name, phone: first(b.phone), email: first(b.email) });
      }
    }
    // Хто в KeyCRM уже записаний з цим номером: якщо інша людина — номер, швидше за все, помилковий
    for (const b of await search("buyer_phone", order.customerPhone.replace(/\D/g, ""))) {
      if (b.full_name && !sameFullName(b.full_name, order.customerName) && new Date(b.created_at || 0) < order.createdAt) {
        phoneOwner = { source: `KeyCRM клієнт #${b.id}`, name: b.full_name, phone: first(b.phone) };
      }
    }
  }

  return { candidates, phoneOwner };
}

export function formatPaidOrderCrmAlert(params: {
  order: AlertOrder;
  kind: PaidOrderCrmProblemKind;
  reason: string;
  attempts?: number;
  paidAmount: number | null;
  paidAt: Date | null;
  matches: ContactMatch[];
  phoneOwner: ContactCandidate | null;
}): string {
  const { order, kind } = params;
  const num = order.publicOrderNumber || order.orderNumber;
  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://nesterchukanatoliy.com").trim().replace(/\/+$/, "");

  const lines: string[] = [];
  lines.push(`🚨 Оплачене замовлення ${num}: у KeyCRM немає оплати`);
  const paid = params.paidAmount ?? (order.paymentStatus === "partial_paid" && order.prepaymentAmount ? order.prepaymentAmount : order.total);
  lines.push(`💳 Оплата Є: ${uah(paid)} через WayForPay${order.externalPaymentId ? ` (транзакція ${order.externalPaymentId})` : ""}${params.paidAt ? `, ${kyivTime(params.paidAt)}` : ""}`);
  lines.push(`💰 Сума замовлення: ${uah(order.total)}`);
  lines.push(order.keycrmOrderId ? `🧾 KeyCRM: #${order.keycrmOrderId}` : "🧾 KeyCRM: замовлення НЕ створено");
  lines.push(`❗ Проблема: ${params.reason.substring(0, 400)}`);
  if (kind === "manual") lines.push("✋ Сайт нічого не змінює в KeyCRM — потрібне рішення людини.");
  else if (kind === "retries_exhausted") lines.push(`🔁 Автоматичні спроби вичерпано (${params.attempts ?? "?"}) — додайте оплату вручну.`);
  else lines.push("🔁 Сайт ще пробує додати оплату автоматично; якщо не вийде — буде окреме повідомлення.");

  lines.push("");
  lines.push(`👤 Покупець: ${order.customerName}, ${phone(order.customerPhone)}${order.customerEmail ? `, ${order.customerEmail}` : ""}`);
  const place = order.deliveryBranchName || order.deliveryAddress;
  if (order.deliveryCity || place) lines.push(`🚚 ${[order.deliveryCity, place].filter(Boolean).join(" · ")}`);

  if (params.phoneOwner) {
    lines.push(`⚠️ Номер ${phone(order.customerPhone)} у KeyCRM уже належить іншій людині: ${params.phoneOwner.name} (${params.phoneOwner.source})`);
  }
  if (params.matches.length > 0) {
    lines.push("");
    lines.push("🔎 Схожі клієнти з ІНШИМ номером:");
    for (const m of params.matches) {
      lines.push(`• ${m.source}: ${phone(m.phone)} — ${m.reasons.join(", ")}`);
    }
  }
  if (params.matches.some((m) => m.strong) || params.phoneOwner) {
    lines.push("💡 Можливо, клієнт помилився в номері телефону. Перевірте номер і зв'яжіться з клієнтом.");
  } else if (params.matches.length === 0) {
    lines.push("🔎 Схожих клієнтів (ім'я, email, відділення, схожий номер) не знайдено.");
  }

  lines.push("");
  lines.push(`🔗 ${siteUrl}/admin/orders/${order.id}`);
  return lines.join("\n");
}

/** Чи вже надсилали сповіщення цього виду для замовлення (позначка — запис в IntegrationLog, без змін схеми БД). */
async function alreadyNotified(orderId: string, kind: PaidOrderCrmProblemKind): Promise<boolean> {
  // Звірка («mismatch») мовчить, якщо про це замовлення вже було будь-яке сповіщення
  const endpoint = kind === "mismatch" ? { startsWith: `${ALERT_ENDPOINT}/` } : `${ALERT_ENDPOINT}/${kind}`;
  const found = await prisma.integrationLog.findFirst({
    where: { integration: ALERT_INTEGRATION, endpoint, entityId: orderId, responseStatus: 200 },
    select: { id: true },
  });
  return !!found;
}

/**
 * Надіслати в Telegram-групу сповіщення про оплачене замовлення без оплати в KeyCRM — один раз на вид проблеми.
 * Ніколи не кидає помилок.
 */
export async function notifyPaidOrderCrmProblem(
  orderId: string,
  problem: { kind: PaidOrderCrmProblemKind; reason: string; attempts?: number }
): Promise<boolean> {
  try {
    if (await alreadyNotified(orderId, problem.kind)) return false;
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      select: {
        id: true, orderNumber: true, publicOrderNumber: true, customerName: true, customerPhone: true, customerEmail: true,
        deliveryCity: true, deliveryBranchRef: true, deliveryBranchName: true, deliveryAddress: true,
        total: true, prepaymentAmount: true, paymentStatus: true, externalPaymentId: true,
        keycrmOrderId: true, keycrmSyncError: true, createdAt: true,
      },
    });
    if (!order) return false;

    const payment = await prisma.paymentEvent.findFirst({
      where: { orderId, eventType: "success" },
      orderBy: { createdAt: "desc" },
      select: { amount: true, createdAt: true },
    });
    const { candidates, phoneOwner } = await collectContactCandidates(order);
    const matches = findContactMatches(order, candidates);

    const text = formatPaidOrderCrmAlert({
      order, kind: problem.kind, reason: problem.reason, attempts: problem.attempts,
      paidAmount: payment?.amount ?? null, paidAt: payment?.createdAt ?? null, matches, phoneOwner,
    });
    const sent = await sendTelegramAlert(text);

    await prisma.integrationLog.create({
      data: {
        integration: ALERT_INTEGRATION,
        direction: "outbound",
        method: "TELEGRAM",
        endpoint: `${ALERT_ENDPOINT}/${problem.kind}`,
        entityType: "order",
        entityId: orderId,
        requestBody: text.substring(0, 5000),
        responseStatus: sent ? 200 : 500,
        errorMessage: sent ? undefined : "Telegram не відповів — спробуємо при наступній звірці",
      },
    });
    logger.info("Paid order CRM alert", { orderId, kind: problem.kind, sent, matches: matches.length, phoneOwner: !!phoneOwner });
    return sent;
  } catch (error) {
    logger.error("Paid order CRM alert failed", { orderId, error: error instanceof Error ? error.message : String(error) });
    return false;
  }
}

