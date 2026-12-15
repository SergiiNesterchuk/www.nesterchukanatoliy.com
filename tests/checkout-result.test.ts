import { test } from "node:test";
import assert from "node:assert/strict";
import { checkoutResultState, returnHintFromWayForPay } from "@/shared/checkout-result";

const card = { paymentMethod: "card_wayforpay", paymentPurpose: "full_payment" };
const cod = { paymentMethod: "cod_cash_on_delivery", paymentPurpose: "cod_prepayment" };

test("сторінка результату показує реальний статус оплати", () => {
  assert.equal(checkoutResultState({ ...card, paymentStatus: "paid" }), "paid");
  assert.equal(checkoutResultState({ ...cod, paymentStatus: "partial_paid" }), "prepaid");
  assert.equal(checkoutResultState({ ...card, paymentStatus: "failed" }), "unpaid");
  assert.equal(checkoutResultState({ ...cod, paymentStatus: "prepayment_failed" }), "unpaid");
  assert.equal(checkoutResultState({ ...card, paymentStatus: "cancelled" }), "unpaid");
  assert.equal(checkoutResultState({ ...card, paymentStatus: "refunded" }), "refunded");
  assert.equal(checkoutResultState({ paymentMethod: "bank_transfer", paymentPurpose: "bank_transfer", paymentStatus: "pending" }), "bank_transfer");
});

test("K-5594: повернулись зі скасованої оплати, колбек ще не дійшов — «не оплачено», а не «оплачено 0 грн»", () => {
  const hint = returnHintFromWayForPay("Declined");
  assert.equal(hint, "failed");
  assert.equal(checkoutResultState({ ...card, paymentStatus: "pending" }, hint), "unpaid");
  assert.equal(checkoutResultState({ ...cod, paymentStatus: "awaiting_prepayment" }, returnHintFromWayForPay("Expired")), "unpaid");
});

test("оплата пройшла, але колбек ще не дійшов — «перевіряємо оплату»", () => {
  assert.equal(checkoutResultState({ ...card, paymentStatus: "pending" }, returnHintFromWayForPay("Approved")), "processing");
  assert.equal(checkoutResultState({ ...card, paymentStatus: "pending" }, null), "processing");
  // Колбек важливіший за підказку з повернення
  assert.equal(checkoutResultState({ ...card, paymentStatus: "paid" }, "failed"), "paid");
});

test("K-5595: покупець натиснув «Скасувати» у WayForPay — повернення без статусу → одразу «не оплачено»", () => {
  const card = { paymentMethod: "card_wayforpay", paymentPurpose: "full_payment" };
  assert.equal(returnHintFromWayForPay(null, true), "failed");
  assert.equal(checkoutResultState({ ...card, paymentStatus: "pending" }, returnHintFromWayForPay(null, true)), "unpaid");
  // GET-повернення (без тіла) нічого не каже — чекаємо колбек
  assert.equal(returnHintFromWayForPay(null, false), null);
  // успішна оплата повертається з Approved — «перевіряємо», а не «не оплачено»
  assert.equal(returnHintFromWayForPay("Approved", false), "approved");
});
