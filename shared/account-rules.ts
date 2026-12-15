/**
 * Правила особистого кабінету покупця без доступу до БД (легко тестувати).
 */
import { COD_PREPAYMENT_AMOUNT } from "./constants";

/** Статуси оплати, за яких покупець може оплатити замовлення з кабінету. */
export const PAYABLE_PAYMENT_STATUSES = ["pending", "failed", "awaiting_prepayment", "prepayment_failed"];

const FINISHED_ORDER_STATUSES = ["completed", "cancelled", "delivered", "returned"];

interface OrderLike {
  status: string;
  paymentStatus: string;
  paymentMethod: string;
  paymentPurpose: string | null;
  deliveryStatus?: string | null;
  total: number;
  prepaymentAmount?: number | null;
}

/** Завершене замовлення: виконане, скасоване, отримане або кошти повернено. */
export function isOrderFinished(order: Pick<OrderLike, "status" | "paymentStatus" | "deliveryStatus">): boolean {
  if (FINISHED_ORDER_STATUSES.includes(order.status)) return true;
  if (order.paymentStatus === "refunded") return true;
  return order.deliveryStatus === "delivered";
}

function isBankTransfer(order: Pick<OrderLike, "paymentMethod" | "paymentPurpose">): boolean {
  return order.paymentMethod === "bank_transfer" || order.paymentPurpose === "bank_transfer";
}

function isCod(order: Pick<OrderLike, "paymentMethod" | "paymentPurpose">): boolean {
  return order.paymentPurpose === "cod_prepayment" || order.paymentMethod.includes("cod");
}

/** Чи показувати кнопку «Оплатити»: оплата ще не надійшла, і її можна внести карткою. */
export function canPayOrder(order: OrderLike): boolean {
  if (isOrderFinished(order)) return false;
  if (isBankTransfer(order)) return false;
  return PAYABLE_PAYMENT_STATUSES.includes(order.paymentStatus);
}

/** Сума до оплати з кабінету: аванс для накладеного платежу, інакше вся сума. */
export function amountToPay(order: OrderLike): number {
  if (isCod(order)) return order.prepaymentAmount || Math.min(COD_PREPAYMENT_AMOUNT, order.total);
  return order.total;
}

/** «Ім'я Прізвище» → { firstName, lastName }. */
export function splitFullName(fullName: string): { firstName: string; lastName: string } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: "", lastName: "" };
  return { firstName: parts[0], lastName: parts.slice(1).join(" ") };
}

/** Ім'я для замовлення і KeyCRM у форматі «Ім'я Прізвище». */
export function joinFullName(firstName?: string | null, lastName?: string | null): string {
  return [firstName, lastName].map((v) => (v || "").trim()).filter(Boolean).join(" ");
}

/** Безпечний callbackUrl для входу: лише відносні шляхи нашого сайту. */
export function safeCallbackUrl(value: string | null | undefined, fallback = "/account/orders"): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return fallback;
  return value;
}
