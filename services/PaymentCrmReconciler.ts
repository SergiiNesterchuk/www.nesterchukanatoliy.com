/**
 * Звірка «оплачено на сайті (WayForPay) ↔ оплата в KeyCRM».
 *
 * Регулярно (instrumentation.ts): оплачені замовлення, у яких через PAYMENT_CRM_ALERT_MINUTES хвилин
 * у KeyCRM немає оплати, → сповіщення в Telegram (один раз) і, якщо це безпечно, — у чергу автоповторів.
 * Звіт (scripts/report-payment-crm-mismatch.ts) використовує ту саму перевірку, але нічого не пише.
 *
 * KeyCRM лише читається (GET замовлення).
 */
import { prisma } from "@/shared/db";
import { createLogger } from "@/shared/logger";
import { OrderRepository } from "@/repositories/OrderRepository";
import {
  PAYMENT_RETRY_WINDOW_DAYS, SITE_PAID_STATUSES,
  decidePaymentWrite, expectedPaidUAH, keycrmHasPayment, summarizeKeycrmPayments,
  type KeycrmPaymentSummary,
} from "@/shared/payment-crm-rules";

const logger = createLogger("PaymentCrmReconciler");

/** Через скільки хвилин після оплати відсутність оплати в KeyCRM — привід сповістити. */
export const PAYMENT_CRM_ALERT_MINUTES = Number(process.env.PAYMENT_CRM_ALERT_MINUTES) || 30;
const CHECK_BATCH = 30;
/** Замовлення, де все гаразд, перевіряємо не частіше ніж раз на 6 год. */
const OK_RECHECK_MS = 6 * 60 * 60 * 1000;
const okCheckedAt = new Map<string, number>();

/** Статуси WayForPay, що означають повернення коштів. */
const WFP_REFUND_STATUSES = ["Refunded", "Voided", "RefundInProcessing"];

export interface PaymentCrmCheck {
  orderId: string;
  orderNumber: string;
  createdAt: Date;
  paidAt: Date;
  paidAmount: number;            // копійки, з WayForPay
  sitePaymentStatus: string;
  siteStatus: string;
  keycrmOrderId: string | null;
  keycrm: KeycrmPaymentSummary | null;   // null — замовлення в KeyCRM немає або API не відповів
  keycrmError: string | null;
  ok: boolean;
  problem: string | null;
}

type CandidateOrder = {
  id: string; orderNumber: string; publicOrderNumber: string | null; createdAt: Date; status: string;
  paymentStatus: string; paymentPurpose: string | null; total: number; prepaymentAmount: number | null;
  externalPaymentId: string | null; keycrmOrderId: string | null; keycrmSyncStatus: string; keycrmSyncError: string | null;
  payments: Array<{ eventType: string; amount: number; createdAt: Date; rawPayload: string | null; provider: string }>;
};

/**
 * Оплачені через WayForPay замовлення за останні days днів, де повернення WayForPay не було.
 * Включно з тими, кому раніше помилково поставили «Кошти повернено»/«скасовано» за даними KeyCRM.
 */
export async function findPaidOrders(days: number, paidBefore: Date): Promise<CandidateOrder[]> {
  const orders = await prisma.order.findMany({
    where: {
      createdAt: { gte: new Date(Date.now() - days * 24 * 60 * 60 * 1000) },
      payments: { some: { eventType: "success", provider: "wayforpay", createdAt: { lt: paidBefore } } },
    },
    select: {
      id: true, orderNumber: true, publicOrderNumber: true, createdAt: true, status: true,
      paymentStatus: true, paymentPurpose: true, total: true, prepaymentAmount: true,
      externalPaymentId: true, keycrmOrderId: true, keycrmSyncStatus: true, keycrmSyncError: true,
      payments: { select: { eventType: true, amount: true, createdAt: true, rawPayload: true, provider: true }, orderBy: { createdAt: "asc" } },
    },
    orderBy: { createdAt: "desc" },
  });
  return orders.filter((o) => !wayforpayRefunded(o.payments));
}

function wayforpayRefunded(events: CandidateOrder["payments"]): boolean {
  return events.some((e) => e.eventType !== "success" && WFP_REFUND_STATUSES.some((s) => (e.rawPayload || "").includes(`"${s}"`)));
}

async function fetchKeycrmOrder(keycrmOrderId: string): Promise<{ data: Record<string, unknown> | null; error: string | null }> {
  const apiKey = process.env.KEYCRM_API_KEY;
  const baseUrl = (process.env.KEYCRM_BASE_URL || "https://openapi.keycrm.app/v1").trim().replace(/\/+$/, "");
  if (!apiKey) return { data: null, error: "KEYCRM_API_KEY не задано" };
  try {
    const res = await fetch(`${baseUrl}/order/${keycrmOrderId}?include=payments`, {
      headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
    });
    if (!res.ok) return { data: null, error: `KeyCRM відповів ${res.status}` };
    return { data: await res.json(), error: null };
  } catch (error) {
    return { data: null, error: error instanceof Error ? error.message : String(error) };
  }
}

/** Перевірити одне замовлення (лише читання). */
export async function checkOrder(order: CandidateOrder): Promise<PaymentCrmCheck> {
  const success = order.payments.filter((e) => e.eventType === "success" && e.provider === "wayforpay");
  const lastPaid = success[success.length - 1];
  const base = {
    orderId: order.id,
    orderNumber: order.publicOrderNumber || order.orderNumber,
    createdAt: order.createdAt,
    paidAt: lastPaid.createdAt,
    paidAmount: lastPaid.amount,
    sitePaymentStatus: order.paymentStatus,
    siteStatus: order.status,
    keycrmOrderId: order.keycrmOrderId,
  };

  if (!order.keycrmOrderId) {
    return { ...base, keycrm: null, keycrmError: null, ok: false, problem: "замовлення немає в KeyCRM" };
  }
  const { data, error } = await fetchKeycrmOrder(order.keycrmOrderId);
  if (!data) {
    return { ...base, keycrm: null, keycrmError: error, ok: false, problem: `KeyCRM не віддає замовлення #${order.keycrmOrderId} (${error})` };
  }
  const summary = summarizeKeycrmPayments(
    data as { payments?: Array<{ id: number; status: string; amount?: number; description?: string }>; status_group_id?: number },
    order.externalPaymentId
  );
  const expected = lastPaid.amount / 100;
  if (keycrmHasPayment(summary, expected)) {
    return { ...base, keycrm: summary, keycrmError: null, ok: true, problem: null };
  }
  const details = [
    summary.paidUAH > 0 ? `у KeyCRM оплачено лише ${summary.paidUAH} грн з ${expected}` : `у KeyCRM оплата «не оплачено» (очікувалось ${expected} грн)`,
    summary.orderCanceled ? "замовлення в KeyCRM скасоване" : null,
    summary.ourPaymentCanceled ? "нашу оплату в KeyCRM скасовано" : null,
  ].filter(Boolean).join("; ");
  return { ...base, keycrm: summary, keycrmError: null, ok: false, problem: details };
}

/**
 * Регулярна звірка (раз на 10 хв). Пише лише на сайті: ставить замовлення в чергу автоповторів
 * (якщо писати в KeyCRM безпечно) і надсилає одне сповіщення в Telegram.
 */
export async function reconcilePaidOrders(now = new Date()): Promise<{ checked: number; problems: number }> {
  if (process.env.CRM_SYNC_ENABLED === "false" || !process.env.KEYCRM_API_KEY) return { checked: 0, problems: 0 };

  const paidBefore = new Date(now.getTime() - PAYMENT_CRM_ALERT_MINUTES * 60 * 1000);
  const orders = (await findPaidOrders(30, paidBefore))
    .filter((o) => SITE_PAID_STATUSES.includes(o.paymentStatus))
    .filter((o) => (okCheckedAt.get(o.id) ?? 0) < now.getTime() - OK_RECHECK_MS)
    .slice(0, CHECK_BATCH);

  let problems = 0;
  const { notifyPaidOrderCrmProblem } = await import("@/services/PaymentCrmAlert");
  for (const order of orders) {
    const result = await checkOrder(order);
    if (result.ok) {
      okCheckedAt.set(order.id, now.getTime());
    } else {
      problems++;
      // Свіжі замовлення, де писати безпечно, — у чергу автоповторів (KeyCRMService.processPendingSyncs)
      const fresh = order.createdAt.getTime() >= now.getTime() - PAYMENT_RETRY_WINDOW_DAYS * 24 * 60 * 60 * 1000;
      const safe = !result.keycrm || decidePaymentWrite(result.keycrm, expectedPaidUAH(order)).action === "write";
      if (fresh && safe && order.keycrmSyncStatus === "synced" && !order.keycrmSyncError) {
        await OrderRepository.updateKeycrmSync(order.id, {
          keycrmSyncStatus: "failed",
          keycrmSyncError: `Звірка: ${result.problem}`.substring(0, 500),
        });
      }
      await notifyPaidOrderCrmProblem(order.id, { kind: "mismatch", reason: result.problem || "оплати в KeyCRM немає" });
    }
    await new Promise((r) => setTimeout(r, 1000)); // ліміт KeyCRM API
  }
  if (orders.length > 0) logger.info("Paid orders reconciled", { checked: orders.length, problems });
  return { checked: orders.length, problems };
}
