import { test } from "node:test";
import assert from "node:assert/strict";
import { decideFailedCallback } from "@/shared/payment-callback-rules";
import { KeyCRMMapper, otherRecipientLine } from "@/integrations/keycrm/KeyCRMMapper";

process.env.AUTH_SECRET = process.env.AUTH_SECRET || "test-secret-for-order-token";

test("токен замовлення: дійсний лише для свого номера", async () => {
  const { orderToken, verifyOrderToken } = await import("@/shared/order-token");
  const t = orderToken("K-5594");
  assert.equal(verifyOrderToken("K-5594", t), true);
  assert.equal(verifyOrderToken("K-5595", t), false);
  assert.equal(verifyOrderToken("K-5594", "x"), false);
  assert.equal(verifyOrderToken("K-5594", null), false);
});

test("K-5594: «Declined» за першою сесією після оплати — ігнорується, а не «кошти повернено»", () => {
  assert.equal(decideFailedCallback({ currentPaymentStatus: "paid", transactionStatus: "Declined", isCodPrepayment: false }).action, "ignore");
  assert.equal(decideFailedCallback({ currentPaymentStatus: "partial_paid", transactionStatus: "Expired", isCodPrepayment: true }).action, "ignore");
});

test("справжнє повернення після оплати — «кошти повернено»; відмова до списання — «не пройшла»", () => {
  assert.deepEqual(decideFailedCallback({ currentPaymentStatus: "paid", transactionStatus: "Refunded", isCodPrepayment: false }),
    { action: "refund", paymentStatus: "refunded", message: "Кошти повернено" });
  assert.equal(decideFailedCallback({ currentPaymentStatus: "partial_paid", transactionStatus: "Voided", isCodPrepayment: true }).action, "refund");
  assert.deepEqual(decideFailedCallback({ currentPaymentStatus: "pending", transactionStatus: "Declined", isCodPrepayment: false }),
    { action: "declined", paymentStatus: "failed", message: "Оплата не пройшла" });
  assert.deepEqual(decideFailedCallback({ currentPaymentStatus: "awaiting_prepayment", transactionStatus: "Declined", isCodPrepayment: true }),
    { action: "declined", paymentStatus: "prepayment_failed", message: "Аванс не пройшов" });
  assert.equal(decideFailedCallback({ currentPaymentStatus: "refunded", transactionStatus: "Refunded", isCodPrepayment: false }).action, "ignore");
});

const order = {
  id: "o1", orderNumber: "K-5594", customerName: "Сергій Нестерчук", customerPhone: "+380994361300", customerEmail: null,
  deliveryMethod: "nova_poshta_branch", deliveryCity: "Бровари", deliveryAddress: null, deliveryBranchRef: "wh", deliveryBranchName: "Поштомат №2101",
  comment: "Тестування", recipientName: "Анатолій Нестерчук", recipientPhone: "+380994361301", total: 28000, paymentStatus: "pending",
  paymentPurpose: "full_payment", prepaymentAmount: null, paymentMethod: "card_wayforpay", externalPaymentId: null,
  utmSource: null, utmMedium: null, utmCampaign: null, utmTerm: null, utmContent: null,
  items: [{ name: "Оцет", sku: "S1", price: 28000, quantity: 1, imageUrl: null }],
};

test("KeyCRM: інший отримувач — першим рядком коментаря менеджера і в доставці", () => {
  const payload = KeyCRMMapper.mapOrderToKeycrm(order, 1);
  assert.equal(payload.manager_comment?.split("\n")[0], "⚠️ ВІДПРАВИТИ ІНШІЙ ЛЮДИНІ (не покупцю): Анатолій Нестерчук, +380994361301");
  assert.equal(payload.shipping?.recipient_full_name, "Анатолій Нестерчук");
  assert.equal(payload.shipping?.recipient_phone, "+380994361301");
  assert.equal(payload.buyer.full_name, "Сергій Нестерчук");
  assert.equal(otherRecipientLine({ recipientName: null, recipientPhone: null }), null);
  // Базовий коментар (його тепер дописують, а не затирають при поверненні коштів) містить отримувача
  assert.ok(KeyCRMMapper.buildManagerComment(order).startsWith("⚠️ ВІДПРАВИТИ ІНШІЙ ЛЮДИНІ"));
});

test("Telegram: повтор після мережевого збою, без повтору на 400", async () => {
  process.env.TELEGRAM_ALERT_BOT_TOKEN = "t"; process.env.TELEGRAM_ALERT_CHAT_ID = "c";
  const alert = await import("@/services/AlertService");
  alert.TELEGRAM_RETRY_DELAYS_MS.splice(0, 2, 1, 1);
  const realFetch = globalThis.fetch;
  try {
    let calls = 0;
    globalThis.fetch = (async () => {
      calls++;
      if (calls < 3) throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ETIMEDOUT" } });
      return new Response('{"ok":true}', { status: 200 });
    }) as typeof fetch;
    assert.equal(await alert.sendTelegramAlert("тест"), true);
    assert.equal(calls, 3);

    calls = 0;
    globalThis.fetch = (async () => { calls++; return new Response('{"ok":false}', { status: 400 }); }) as typeof fetch;
    assert.equal(await alert.sendTelegramAlert("тест"), false);
    assert.equal(calls, 1, "помилку запиту (400) не повторюємо");

    calls = 0;
    globalThis.fetch = (async () => { calls++; throw new TypeError("fetch failed"); }) as typeof fetch;
    assert.equal(await alert.sendTelegramAlert("тест"), false);
    assert.equal(calls, 3, "3 спроби, потім здаємось — досилання підхопить фонова задача");
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.TELEGRAM_ALERT_BOT_TOKEN; delete process.env.TELEGRAM_ALERT_CHAT_ID;
  }
});

test("KeyCRM: коментар клієнта не дублюється в коментарі менеджера (він у buyer_comment)", () => {
  const payload = KeyCRMMapper.mapOrderToKeycrm(order, 1);
  assert.equal(payload.buyer_comment, "Тестування");
  assert.ok(!payload.manager_comment?.includes("Тестування"));
});

test("Viber для клієнтів у форматі 093-000-3008", async () => {
  const { formatPhoneDisplay } = await import("@/shared/viber");
  assert.equal(formatPhoneDisplay("0930003008"), "093-000-3008");
  assert.equal(formatPhoneDisplay("+380930003008"), "093-000-3008");
});

test("Telegram: рядок про іншого отримувача, якщо стоїть галочка", async () => {
  const { formatPaidOrderMessage } = await import("@/services/OrderPaidNotifier");
  const base = {
    id: "o1", orderNumber: "K-5595", publicOrderNumber: null, customerName: "Сергій Нестерчук", customerPhone: "+380994361300",
    keycrmOrderId: "4744", total: 28000, prepaymentAmount: null, paymentStatus: "paid", paymentPurpose: "full_payment",
    paymentMethod: "card_wayforpay", deliveryMethod: "nova_poshta_branch", deliveryCity: "Бровари", deliveryBranchName: "Поштомат №2101",
    deliveryAddress: null, items: [{ name: "Оцет", quantity: 1, lineTotal: 28000 }],
  };
  const withRecipient = formatPaidOrderMessage({ ...base, recipientName: "Анатолій Нестерчук", recipientPhone: "+380994361301" });
  assert.ok(withRecipient.includes("⚠️ Отримувач — інша людина: Анатолій Нестерчук, +380 99 436 13 01"), withRecipient);
  assert.ok(!formatPaidOrderMessage(base).includes("Отримувач"));
});
