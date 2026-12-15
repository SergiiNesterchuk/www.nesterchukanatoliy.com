/**
 * Що показати покупцю після оформлення / повернення з WayForPay.
 * Джерело правди — статус оплати в БД; підказка з WayForPay (transactionStatus у поверненні)
 * лише допомагає, поки колбек оплати ще не дійшов. Без доступу до БД — легко тестувати.
 */

export type CheckoutResultState =
  | "paid"          // оплачено повністю
  | "prepaid"       // аванс отримано, решта при отриманні
  | "bank_transfer" // оплата на рахунок: менеджер надішле реквізити
  | "accepted"      // прийнято без онлайн-оплати (старі способи)
  | "refunded"      // кошти повернено
  | "unpaid"        // платіж не пройшов / скасовано — замовлення не оплачено
  | "processing";   // онлайн-оплата ще не підтверджена — чекаємо колбек

export type ReturnHint = "approved" | "failed" | null;

/**
 * transactionStatus із повернення WayForPay → підказка для сторінки результату.
 * cameBackWithoutStatus — WayForPay повернув покупця POST-запитом без статусу транзакції:
 * так буває, коли покупець натиснув «Скасувати» (успішна оплата повертається з «Approved»).
 */
export function returnHintFromWayForPay(transactionStatus: string | null | undefined, cameBackWithoutStatus = false): ReturnHint {
  if (!transactionStatus) return cameBackWithoutStatus ? "failed" : null;
  if (transactionStatus === "Approved") return "approved";
  if (["Declined", "Expired", "Voided", "Refunded", "RefundInProcessing"].includes(transactionStatus)) return "failed";
  return null;
}

export function checkoutResultState(
  order: { paymentStatus: string; paymentMethod: string; paymentPurpose: string | null },
  hint: ReturnHint = null
): CheckoutResultState {
  const s = order.paymentStatus;
  if (s === "paid") return "paid";
  if (s === "partial_paid") return "prepaid";
  if (s === "refunded") return "refunded";
  if (order.paymentMethod === "bank_transfer" || order.paymentPurpose === "bank_transfer") return "bank_transfer";
  if (s === "cod_pending") return "accepted";
  if (["failed", "prepayment_failed", "cancelled"].includes(s)) return "unpaid";
  // pending / awaiting_prepayment: колбек ще не дійшов
  return hint === "failed" ? "unpaid" : "processing";
}

/** Скільки чекати підтвердження онлайн-оплати на сторінці результату, перш ніж показати «не оплачено». */
export const PAYMENT_CONFIRM_WAIT_MS = 45_000;
