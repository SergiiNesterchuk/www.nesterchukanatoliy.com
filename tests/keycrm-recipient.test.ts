import { test } from "node:test";
import assert from "node:assert/strict";
import { KeyCRMMapper } from "@/integrations/keycrm/KeyCRMMapper";
import { syncCustomerData } from "@/services/KeyCRMOrderSync";

const order = {
  id: "o1", orderNumber: "K-5001", customerName: "Сергій Нестерчук", customerPhone: "+380671234567", customerEmail: null,
  deliveryMethod: "nova_poshta_branch", deliveryCity: "Київ", deliveryAddress: null, deliveryBranchRef: "wh", deliveryBranchName: "Відділення №1",
  comment: null, total: 50000, paymentStatus: "pending", paymentPurpose: "full_payment", prepaymentAmount: null,
  paymentMethod: "card_wayforpay", externalPaymentId: null,
  utmSource: null, utmMedium: null, utmCampaign: null, utmTerm: null, utmContent: null,
  items: [{ name: "Оцет", sku: "S1", price: 50000, quantity: 1, imageUrl: null }],
};

test("KeyCRM: без окремого отримувача отримувач = покупець (як раніше)", () => {
  const payload = KeyCRMMapper.mapOrderToKeycrm(order, 1);
  assert.equal(payload.buyer.full_name, "Сергій Нестерчук");
  assert.equal(payload.shipping?.recipient_full_name, "Сергій Нестерчук");
  assert.equal(payload.shipping?.recipient_phone, "+380671234567");
  assert.ok(!payload.manager_comment?.includes("ІНШІЙ ЛЮДИНІ"));
});

test("KeyCRM: окремий отримувач іде в доставку, покупець лишається покупцем", () => {
  const payload = KeyCRMMapper.mapOrderToKeycrm({ ...order, recipientName: "Анна Коваль", recipientPhone: "+380501112233" }, 1);
  assert.equal(payload.buyer.full_name, "Сергій Нестерчук");
  assert.equal(payload.buyer.phone, "+380671234567");
  assert.equal(payload.shipping?.recipient_full_name, "Анна Коваль");
  assert.equal(payload.shipping?.recipient_phone, "+380501112233");
  assert.equal(payload.manager_comment?.split("\n")[0], "⚠️ ВІДПРАВИТИ ІНШІЙ ЛЮДИНІ (не покупцю): Анна Коваль, +380501112233");
});

const syncOrder = { id: "o1", orderNumber: "K-5001", customerName: "Сергій Нестерчук", customerPhone: "+380671234567", deliveryCity: "Київ", deliveryBranchName: "Відділення №1" };

test("звірка з KeyCRM: з отримувачем зміни пишуться в отримувача, не в покупця", () => {
  const update: Record<string, unknown> = {};
  const history: Array<{ source: string; oldStatus: string; newStatus: string; message: string }> = [];
  const data = { shipping: { recipient_full_name: "Анна Коваль-Нова", recipient_phone: "+380501112244" } };
  syncCustomerData(data, { ...syncOrder, recipientName: "Анна Коваль", recipientPhone: "+380501112233" }, update, history);
  assert.deepEqual(update, { recipientPhone: "+380501112244", recipientName: "Анна Коваль-Нова" });
});

test("звірка з KeyCRM: той самий отримувач — нічого не змінюється", () => {
  const update: Record<string, unknown> = {};
  syncCustomerData({ shipping: { recipient_full_name: "Анна Коваль", recipient_phone: "380501112233" } },
    { ...syncOrder, recipientName: "Анна Коваль", recipientPhone: "+380501112233" }, update, []);
  assert.deepEqual(update, {});
});

test("звірка з KeyCRM: без отримувача — як раніше, змінюється покупець", () => {
  const update: Record<string, unknown> = {};
  syncCustomerData({ shipping: { recipient_full_name: "Сергій Н.", recipient_phone: "+380671234567" } }, syncOrder, update, []);
  assert.deepEqual(update, { customerName: "Сергій Н." });
});
