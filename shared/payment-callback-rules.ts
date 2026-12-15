/**
 * Що робити з неуспішним колбеком оплати. Без доступу до БД — легко тестувати.
 *
 * Для одного замовлення WayForPay може надіслати кілька колбеків від різних сесій оплати
 * (покупець скасував першу спробу й оплатив з кабінету). Відмова за старою сесією
 * не повинна «скасовувати» вже отриману оплату.
 */

const REFUND_STATUSES = ["Refunded", "Voided", "RefundInProcessing"];

export type FailedCallbackDecision =
  | { action: "ignore"; reason: string }                       // відмова за іншою сесією — оплата вже є
  | { action: "refund"; paymentStatus: "refunded"; message: string }
  | { action: "declined"; paymentStatus: "failed" | "prepayment_failed"; message: string };

export function decideFailedCallback(input: {
  currentPaymentStatus: string;
  transactionStatus?: string;
  isCodPrepayment: boolean;
}): FailedCallbackDecision {
  const charged = ["paid", "partial_paid"].includes(input.currentPaymentStatus);
  const isRefund = REFUND_STATUSES.includes(input.transactionStatus || "");

  if (charged && isRefund) {
    return { action: "refund", paymentStatus: "refunded", message: input.isCodPrepayment ? "Аванс скасовано / кошти повернено" : "Кошти повернено" };
  }
  if (charged) {
    return { action: "ignore", reason: `Відмова ${input.transactionStatus || ""} за іншою сесією оплати — замовлення вже оплачене` };
  }
  if (input.currentPaymentStatus === "refunded") {
    return { action: "ignore", reason: "Кошти вже повернено" };
  }
  return input.isCodPrepayment
    ? { action: "declined", paymentStatus: "prepayment_failed", message: "Аванс не пройшов" }
    : { action: "declined", paymentStatus: "failed", message: "Оплата не пройшла" };
}
