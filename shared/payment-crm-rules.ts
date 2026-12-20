/**
 * Правила «оплата на сайті ↔ оплата в KeyCRM». Без доступу до БД і мережі — легко тестувати.
 *
 * Головне правило: якщо WayForPay підтвердив оплату, KeyCRM має її бачити. Сайт сам дописує оплату
 * в KeyCRM (з повторами), а там, де це небезпечно (замовлення скасоване в KeyCRM, нашу оплату там скасували),
 * нічого не пише — лише сповіщає людей.
 */

/** Паузи між автоматичними спробами довести оплату до KeyCRM: хвилини → години (~4,7 доби сумарно). */
export const PAYMENT_RETRY_DELAYS_MIN = [1, 2, 5, 10, 20, 40, 60, 120, 240, 480, 720, 1440, 1440, 1440];
export const MAX_PAYMENT_SYNC_RETRIES = PAYMENT_RETRY_DELAYS_MIN.length;
/** Скільки днів після оформлення оплачене замовлення ще доводимо автоматично. */
export const PAYMENT_RETRY_WINDOW_DAYS = 7;

/** Пауза перед наступною спробою (retries — скільки спроб уже було). */
export function paymentRetryDelayMs(retries: number): number {
  const minutes = PAYMENT_RETRY_DELAYS_MIN[Math.min(Math.max(retries, 0), PAYMENT_RETRY_DELAYS_MIN.length - 1)];
  return minutes * 60 * 1000;
}

/** Чи настав час наступної спроби. lastAttemptAt — остання реальна спроба (запит у KeyCRM), а не будь-яке оновлення замовлення. */
export function isRetryDue(retries: number, lastAttemptAt: Date | null, now = new Date()): boolean {
  if (!lastAttemptAt) return true;
  return now.getTime() - lastAttemptAt.getTime() >= paymentRetryDelayMs(retries);
}

export const SITE_PAID_STATUSES = ["paid", "partial_paid"];
/** Група статусів KeyCRM «Скасовано». */
export const KEYCRM_CANCELED_GROUP_ID = 6;

export interface KeycrmPaymentLike {
  id: number;
  status: string;
  amount?: number | string;
  description?: string | null;
}

export interface KeycrmPaymentSummary {
  /** Сума оплачених (paid) оплат, грн. */
  paidUAH: number;
  /** Замовлення в KeyCRM скасоване. */
  orderCanceled: boolean;
  /** Нашу оплату (за ID транзакції WayForPay) у KeyCRM хтось скасував. */
  ourPaymentCanceled: boolean;
}

export function summarizeKeycrmPayments(
  keycrmOrder: { payments?: KeycrmPaymentLike[]; status_group_id?: number | null },
  externalPaymentId?: string | null
): KeycrmPaymentSummary {
  const payments = keycrmOrder.payments || [];
  const paidUAH = payments
    .filter((p) => p.status === "paid")
    .reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
  const ourPaymentCanceled = !!externalPaymentId && payments.some(
    (p) => ["canceled", "cancelled", "refunded"].includes(p.status) && (p.description || "").includes(externalPaymentId)
  );
  return {
    paidUAH,
    orderCanceled: keycrmOrder.status_group_id === KEYCRM_CANCELED_GROUP_ID,
    ourPaymentCanceled,
  };
}

/** Скільки (грн) сайт отримав через WayForPay: аванс для накладеного платежу або вся сума. */
export function expectedPaidUAH(order: { total: number; prepaymentAmount: number | null; paymentPurpose: string | null; paymentStatus: string }): number {
  const isPrepay = order.paymentPurpose === "cod_prepayment" || order.paymentStatus === "partial_paid";
  const kopiyky = isPrepay && order.prepaymentAmount ? order.prepaymentAmount : order.total;
  return kopiyky / 100;
}

/** Чи бачить KeyCRM отриману оплату (з копійчаним допуском). */
export function keycrmHasPayment(summary: KeycrmPaymentSummary, expectedUAH: number): boolean {
  return summary.paidUAH + 0.01 >= expectedUAH;
}

export type PaymentWriteDecision =
  | { action: "skip"; reason: string }       // оплата в KeyCRM уже є
  | { action: "write" }                       // можна дописати/оновити оплату
  | { action: "manual"; reason: string };     // писати небезпечно — лише сповіщення

/** Чи можна сайту самому дописати оплату в замовлення KeyCRM. */
export function decidePaymentWrite(summary: KeycrmPaymentSummary, expectedUAH: number): PaymentWriteDecision {
  if (keycrmHasPayment(summary, expectedUAH)) return { action: "skip", reason: "оплата вже є в KeyCRM" };
  if (summary.orderCanceled) {
    return { action: "manual", reason: "замовлення скасоване в KeyCRM, а клієнт оплатив на сайті" };
  }
  if (summary.ourPaymentCanceled) {
    return { action: "manual", reason: "оплату цього замовлення в KeyCRM скасували вручну, а WayForPay повернення не підтверджував" };
  }
  return { action: "write" };
}

/**
 * Статус оплати на сайті за даними KeyCRM (вебхук / періодична звірка).
 * «Кошти повернено» з KeyCRM не ставимо ніколи: повернення підтверджує лише WayForPay (колбек Refunded/Voided).
 * Отриману оплату (підтверджену WayForPay) KeyCRM не знижує — розбіжність ловить звірка і сповіщає.
 */
export function decidePaymentStatusFromKeycrm(input: {
  sitePaymentStatus: string;
  orderTotal: number;           // копійки
  keycrmPaymentStatus: string;  // payment_status замовлення KeyCRM
  payments?: Array<{ status?: unknown; amount?: unknown }>;
  paymentsTotalUAH?: number;
}): { paymentStatus: string; message: string } | null {
  let paidAmount = 0;
  let canceledAmount = 0;
  let hasActivePayment = false;
  for (const p of input.payments || []) {
    const status = String(p.status || "");
    const amount = Number(p.amount || 0) * 100;
    if (status === "paid" || status === "approved") { paidAmount += amount; hasActivePayment = true; }
    else if (status === "canceled" || status === "refunded") { canceledAmount += amount; }
  }
  const paymentsTotal = (input.paymentsTotalUAH || 0) * 100;
  const sitePaid = SITE_PAID_STATUSES.includes(input.sitePaymentStatus);
  const paymentCanceled = (canceledAmount > 0 && !hasActivePayment) || input.keycrmPaymentStatus === "refunded";

  let result: { paymentStatus: string; message: string } | null = null;
  if (paidAmount >= input.orderTotal && paidAmount > 0) {
    result = { paymentStatus: "paid", message: `Оплату отримано повністю: ${(paidAmount / 100).toFixed(0)} грн` };
  } else if (paidAmount > 0) {
    result = { paymentStatus: "partial_paid", message: `Часткову оплату отримано: ${(paidAmount / 100).toFixed(0)} грн` };
  } else if (paymentCanceled) {
    // Оплати не було: лише «очікує» → «платіж скасовано». Отриману оплату не чіпаємо (див. вище).
    if (["pending", "awaiting_prepayment", "cod_pending"].includes(input.sitePaymentStatus)) {
      result = { paymentStatus: "cancelled", message: "Платіж скасовано (оплати не було)" };
    }
  } else if (input.keycrmPaymentStatus === "paid" || (paymentsTotal > 0 && paymentsTotal >= input.orderTotal)) {
    result = { paymentStatus: "paid", message: "Оплату отримано" };
  } else if (input.keycrmPaymentStatus === "partially_paid" || (paymentsTotal > 0 && paymentsTotal < input.orderTotal)) {
    result = { paymentStatus: "partial_paid", message: "Часткову оплату отримано" };
  } else if (input.keycrmPaymentStatus === "not_paid") {
    if (!["pending", "cod_pending", "awaiting_prepayment", "failed", "prepayment_failed", "paid", "partial_paid", "refunded", "cancelled"].includes(input.sitePaymentStatus)) {
      result = { paymentStatus: "pending", message: "Оплата очікується" };
    }
  }

  // Повна оплата на сайті не знижується до часткової через неповні дані KeyCRM
  if (result && sitePaid && input.sitePaymentStatus === "paid" && result.paymentStatus === "partial_paid") return null;
  if (!result || result.paymentStatus === input.sitePaymentStatus) return null;
  return result;
}

// ---------------------------------------------------------------------------
// «Можливо, клієнт помилився номером»: схожі клієнти за іншими даними
// ---------------------------------------------------------------------------

function digits(phone: string | null | undefined): string {
  return (phone || "").replace(/\D/g, "").slice(-9); // без коду країни
}

/** Номери відрізняються однією-двома цифрами або переставленими сусідніми цифрами. */
export function phonesLookAlike(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = digits(a);
  const y = digits(b);
  if (x.length !== 9 || y.length !== 9 || x === y) return false;
  let diff = 0;
  for (let i = 0; i < 9; i++) if (x[i] !== y[i]) diff++;
  if (diff <= 2) return true;
  // одна перестановка сусідніх цифр
  for (let i = 0; i < 8; i++) {
    const swapped = x.slice(0, i) + x[i + 1] + x[i] + x.slice(i + 2);
    if (swapped === y) return true;
  }
  return false;
}

export function samePhone(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = digits(a);
  return x.length === 9 && x === digits(b);
}

function normalizeName(name: string | null | undefined): string[] {
  return (name || "")
    .toLowerCase()
    .replace(/ʼ|’|'|`/g, "")
    .replace(/[^\p{L}\s-]/gu, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1)
    .sort();
}

/** Ім'я + прізвище збігаються (порядок слів і регістр не важливі; по батькові може бути лише в одному). */
export function sameFullName(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = normalizeName(a);
  const y = normalizeName(b);
  if (x.length < 2 || y.length < 2) return false;
  const [shorter, longer] = x.length <= y.length ? [x, y] : [y, x];
  return shorter.every((w) => longer.includes(w));
}

export interface ContactCandidate {
  source: string;           // напр. "сайт K-5501" або "KeyCRM клієнт #3938"
  name?: string | null;
  phone?: string | null;
  email?: string | null;
  city?: string | null;
  branchRef?: string | null;
  branchName?: string | null;
}

export interface ContactMatch {
  source: string;
  phone: string | null;
  reasons: string[];
  /** Сильний збіг: схожий номер, або той самий email, або ім'я + те саме відділення. */
  strong: boolean;
}

/**
 * Знайти серед інших клієнтів/замовлень схожих на цього покупця, але з іншим номером телефону.
 * Збіг одного лише міста не рахується (надто часто).
 */
export function findContactMatches(
  order: { customerName: string; customerPhone: string; customerEmail?: string | null; deliveryCity?: string | null; deliveryBranchRef?: string | null; deliveryBranchName?: string | null },
  candidates: ContactCandidate[]
): ContactMatch[] {
  const matches: ContactMatch[] = [];
  const seen = new Set<string>();
  const email = (order.customerEmail || "").trim().toLowerCase();

  for (const c of candidates) {
    if (samePhone(c.phone, order.customerPhone)) continue; // той самий номер — це не «помилка в номері»
    const reasons: string[] = [];
    const nameMatch = sameFullName(c.name, order.customerName);
    const emailMatch = !!email && (c.email || "").trim().toLowerCase() === email;
    const branchMatch = !!(
      (order.deliveryBranchRef && c.branchRef && order.deliveryBranchRef === c.branchRef)
      || (order.deliveryBranchName && c.branchName && order.deliveryBranchName.trim() === c.branchName.trim())
    );
    const cityMatch = !!order.deliveryCity && !!c.city && order.deliveryCity.trim().toLowerCase() === c.city.trim().toLowerCase();
    const phoneAlike = phonesLookAlike(c.phone, order.customerPhone);

    if (phoneAlike) reasons.push("схожий номер (відрізняється 1–2 цифрами)");
    if (nameMatch) reasons.push("те саме ім'я та прізвище");
    if (emailMatch) reasons.push("той самий email");
    if (branchMatch) reasons.push("те саме відділення/поштомат НП");
    else if (cityMatch && reasons.length > 0) reasons.push("те саме місто");

    // Лише відділення без імені — не збіг (там отримують сотні людей); лише ім'я — слабкий збіг
    const strong = phoneAlike || emailMatch || (nameMatch && (branchMatch || cityMatch));
    if (!strong && !nameMatch) continue;

    const key = `${digits(c.phone)}|${c.source}`;
    if (seen.has(key)) continue;
    seen.add(key);
    matches.push({ source: c.source, phone: c.phone || null, reasons, strong });
  }

  return matches.sort((a, b) => Number(b.strong) - Number(a.strong) || b.reasons.length - a.reasons.length).slice(0, 5);
}
