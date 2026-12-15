/**
 * Підписаний токен замовлення для сторінки результату й повторної оплати без входу.
 * Видається лише браузеру, який оформив замовлення (у відповіді чекауту і в returnUrl WayForPay).
 */
import { createHmac, timingSafeEqual } from "node:crypto";

function secret(): string {
  const s = process.env.AUTH_SECRET || process.env.ADMIN_JWT_SECRET;
  if (!s) throw new Error("AUTH_SECRET is not set");
  return s;
}

/** Скільки днів після оформлення посилання з токеном відкриває сторінку статусу без форми. */
export const ORDER_TOKEN_STATUS_DAYS = 30;

export function orderToken(orderNumber: string): string {
  return createHmac("sha256", secret()).update(`order-result:${orderNumber}`).digest("hex").slice(0, 32);
}

export function verifyOrderToken(orderNumber: string, token: string | null | undefined): boolean {
  if (!token || !/^[0-9a-f]{32}$/.test(token)) return false;
  try {
    return timingSafeEqual(Buffer.from(orderToken(orderNumber)), Buffer.from(token));
  } catch {
    return false;
  }
}
