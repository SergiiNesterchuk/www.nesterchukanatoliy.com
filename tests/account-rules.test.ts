import { test } from "node:test";
import assert from "node:assert/strict";
import { amountToPay, canPayOrder, isOrderFinished, joinFullName, safeCallbackUrl, splitFullName } from "@/shared/account-rules";

const base = { status: "new", paymentStatus: "pending", paymentMethod: "card_wayforpay", paymentPurpose: "full_payment", deliveryStatus: null, total: 100000, prepaymentAmount: null };

test("активні та завершені замовлення", () => {
  assert.equal(isOrderFinished(base), false);
  assert.equal(isOrderFinished({ ...base, status: "delivery" }), false);
  for (const status of ["completed", "cancelled", "delivered", "returned"]) {
    assert.equal(isOrderFinished({ ...base, status }), true, status);
  }
  assert.equal(isOrderFinished({ ...base, paymentStatus: "refunded" }), true);
  assert.equal(isOrderFinished({ ...base, status: "delivery", deliveryStatus: "delivered" }), true);
});

test("кнопка «Оплатити»", () => {
  assert.equal(canPayOrder(base), true);
  assert.equal(canPayOrder({ ...base, paymentStatus: "failed" }), true);
  assert.equal(canPayOrder({ ...base, paymentStatus: "paid" }), false);
  assert.equal(canPayOrder({ ...base, paymentStatus: "partial_paid" }), false);
  assert.equal(canPayOrder({ ...base, status: "cancelled" }), false);
  assert.equal(canPayOrder({ ...base, paymentMethod: "bank_transfer", paymentPurpose: "bank_transfer" }), false);
  assert.equal(canPayOrder({ ...base, paymentMethod: "cod_cash_on_delivery", paymentPurpose: "cod_prepayment", paymentStatus: "prepayment_failed" }), true);
});

test("сума до оплати: аванс для накладеного платежу", () => {
  assert.equal(amountToPay(base), 100000);
  const cod = { ...base, paymentMethod: "cod_cash_on_delivery", paymentPurpose: "cod_prepayment" };
  assert.equal(amountToPay({ ...cod, prepaymentAmount: 20000 }), 20000);
  assert.equal(amountToPay(cod), 20000);
});

test("ім'я та прізвище", () => {
  assert.deepEqual(splitFullName("  Сергій   Нестерчук "), { firstName: "Сергій", lastName: "Нестерчук" });
  assert.deepEqual(splitFullName("Анна Марія Коваль"), { firstName: "Анна", lastName: "Марія Коваль" });
  assert.deepEqual(splitFullName("Олег"), { firstName: "Олег", lastName: "" });
  assert.equal(joinFullName("Сергій", "Нестерчук"), "Сергій Нестерчук");
  assert.equal(joinFullName("Олег", ""), "Олег");
});

test("повернення після входу лише на наш сайт", () => {
  assert.equal(safeCallbackUrl("/zhyvyi-otset/?x=1"), "/zhyvyi-otset/?x=1");
  assert.equal(safeCallbackUrl("https://evil.example"), "/account/orders");
  assert.equal(safeCallbackUrl("//evil.example"), "/account/orders");
  assert.equal(safeCallbackUrl("/\\evil.example"), "/account/orders");
  assert.equal(safeCallbackUrl(null), "/account/orders");
});
