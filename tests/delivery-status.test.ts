import { test } from "node:test";
import assert from "node:assert/strict";
import { nextDeliveryStatus, type DeliveryInput } from "@/shared/delivery-status-rules";
import { customerDeliveryStatus } from "@/shared/order-statuses";

const noTtn = (oldDelivery: string, orderStatus: string, statusNameStatus: string | null = null): DeliveryInput => ({
  oldDelivery, hadTracking: false, newTrackingCode: null, trackingChanged: false, npStatus: null, statusNameStatus, orderStatus,
});

test("без ТТН: статус доставки йде за статусом замовлення, включно з відкатом (K-5595)", () => {
  // Нове → Прийнято → Передано в доставку → Нове → Прийнято → Виконано → Нове → Скасовано
  let d = "pending";
  const step = (orderStatus: string, name: string | null = null) => { d = nextDeliveryStatus(noTtn(d, orderStatus, name)) ?? d; return d; };
  assert.equal(step("approval"), "pending");
  assert.equal(step("delivery", "shipped"), "shipped");
  assert.equal(step("new"), "pending", "відкат «Передано в доставку» → «Нове» прибирає «Відправлено»");
  assert.equal(step("completed"), "delivered");
  assert.equal(step("new"), "pending", "після «Виконано» назад — більше не «Доставлено»");
  assert.equal(step("cancelled"), "pending");
  assert.equal(customerDeliveryStatus({ status: "cancelled", paymentStatus: "refunded", deliveryStatus: d, trackingNumber: null }), "none");
});

test("скасоване без ТТН у кабінеті — «—», навіть якщо в базі лишилось «Доставлено» (як K-5595 зараз)", () => {
  assert.equal(customerDeliveryStatus({ status: "cancelled", paymentStatus: "refunded", deliveryStatus: "delivered", trackingNumber: null }), "none");
  // з ТТН — реальний стан посилки
  assert.equal(customerDeliveryStatus({ status: "cancelled", paymentStatus: "paid", deliveryStatus: "returned", trackingNumber: "20451600000001" }), "returned");
});

const withTtn = (p: Partial<DeliveryInput>): DeliveryInput => ({
  oldDelivery: "shipped", hadTracking: true, newTrackingCode: "20450000000001", trackingChanged: false,
  npStatus: null, statusNameStatus: null, orderStatus: "delivery", ...p,
});

test("з ТТН: статус з Нової Пошти, ніколи не відкочується", () => {
  assert.equal(nextDeliveryStatus(withTtn({ npStatus: "in_transit" })), "in_transit");
  assert.equal(nextDeliveryStatus(withTtn({ oldDelivery: "delivered", npStatus: "in_transit" })), null, "«Доставлено» не стає «В дорозі»");
  assert.equal(nextDeliveryStatus(withTtn({ oldDelivery: "arrived", orderStatus: "new" })), null, "відкат статусу замовлення не чіпає посилку з ТТН");
  assert.equal(nextDeliveryStatus(withTtn({ oldDelivery: "delivered", npStatus: "returned" })), "returned", "повернення — завжди");
  assert.equal(nextDeliveryStatus(withTtn({ oldDelivery: "shipped", orderStatus: "completed" })), "delivered");
});

test("ТТН з'явилась — «Відправлено»; нова ТТН замість старої — статус скидається", () => {
  assert.equal(nextDeliveryStatus({ ...noTtn("pending", "delivery"), newTrackingCode: "20450000000001", trackingChanged: true }), "shipped");
  assert.equal(nextDeliveryStatus({ ...noTtn("pending", "delivery"), newTrackingCode: "20450000000001", trackingChanged: true, npStatus: "in_transit" }), "in_transit");
  // стара посилка «Доставлено», створили нову ТТН — рахуємо заново
  assert.equal(nextDeliveryStatus(withTtn({ oldDelivery: "delivered", newTrackingCode: "20450000000002", trackingChanged: true })), "shipped");
  assert.equal(nextDeliveryStatus(withTtn({ oldDelivery: "delivered", newTrackingCode: "20450000000002", trackingChanged: true, npStatus: "arrived" })), "arrived");
});
