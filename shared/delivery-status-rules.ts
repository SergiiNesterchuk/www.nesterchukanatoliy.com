/**
 * Статус доставки для замовлення (змішане правило, погоджено 15.12.2026). Без доступу до БД — легко тестувати.
 *
 * - Є ТТН: статус береться з Нової Пошти і ніколи не відкочується назад
 *   (KeyCRM інколи віддає старіший статус); «повернення» і «проблема з доставкою» — завжди.
 * - Зміна ТТН (нова накладна замість старої): статус скидається і рахується заново від «Відправлено».
 * - Немає ТТН: посилки ще немає — статус доставки йде за статусом замовлення, включно з поверненням назад
 *   (напр. «Передано в доставку» → «Нове» прибирає «Відправлено»); скасоване без ТТН — «—» (pending).
 */

export const DELIVERY_ORDER = ["pending", "preparing", "shipped", "in_transit", "arrived", "delivered"];
const ALWAYS_APPLY = ["returned", "delivery_issue"];

function rank(status: string): number {
  const i = DELIVERY_ORDER.indexOf(status);
  return i === -1 ? 0 : i;
}

export interface DeliveryInput {
  oldDelivery: string;            // поточний статус доставки на сайті ("pending", якщо порожній)
  hadTracking: boolean;           // на сайті вже була ТТН
  newTrackingCode: string | null; // ТТН з KeyCRM у цій синхронізації (null — не передано)
  trackingChanged: boolean;       // ТТН з'явилась або змінилась
  npStatus: string | null;        // статус з Нової Пошти (shipping_status у KeyCRM), уже зведений до нашого
  statusNameStatus: string | null;// статус доставки, виведений з назви статусу KeyCRM («Доставлено», «Повернення»)
  orderStatus: string;            // публічний статус замовлення: new, approval, production, delivery, completed, cancelled…
}

/** Новий статус доставки або null, якщо змінювати не треба. */
export function nextDeliveryStatus(i: DeliveryInput): string | null {
  const hasTracking = i.hadTracking || !!i.newTrackingCode;

  if (hasTracking) {
    // Нова ТТН замість старої — рахуємо заново від «Відправлено», а не від статусу старої посилки
    const replaced = i.trackingChanged && i.hadTracking;
    const base = replaced || (i.trackingChanged && i.oldDelivery === "pending") ? "shipped" : i.oldDelivery;
    let candidate = i.npStatus ?? (i.orderStatus === "completed" ? "delivered" : null);
    if (candidate && !ALWAYS_APPLY.includes(candidate) && !ALWAYS_APPLY.includes(base) && rank(candidate) < rank(base)) {
      candidate = null; // з ТТН не відкочуємо
    }
    const result = candidate ?? base;
    return result !== i.oldDelivery ? result : null;
  }

  // Без ТТН — дзеркало статусу замовлення
  let target: string;
  if (i.orderStatus === "delivery") target = i.statusNameStatus ?? "shipped";
  else if (i.orderStatus === "completed") target = "delivered";
  else target = "pending"; // нове, прийняте, у виробництві, скасоване — посилки немає
  return target !== i.oldDelivery ? target : null;
}

/** Що бачить покупець для скасованого замовлення: без ТТН посилки не було — «—». */
export function cancelledDeliveryForCustomer(deliveryStatus: string | null, trackingNumber: string | null | undefined): string {
  if (!trackingNumber) return "none";
  const moved = ["shipped", "in_transit", "arrived", "delivered", "returned", "delivery_issue"].includes(deliveryStatus || "");
  return moved ? deliveryStatus! : "none";
}
