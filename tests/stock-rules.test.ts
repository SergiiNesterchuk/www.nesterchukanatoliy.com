import { test } from "node:test";
import assert from "node:assert/strict";
import { isOrderable, unavailableMessage } from "@/shared/stock-rules";

test("товар можна замовити лише активний, в наявності і з ненульовим залишком", () => {
  assert.equal(isOrderable({ isActive: true, stockStatus: "in_stock", quantity: null }), true);
  assert.equal(isOrderable({ isActive: true, stockStatus: "in_stock", quantity: 3 }), true);
  assert.equal(isOrderable({ isActive: true, stockStatus: "in_stock", quantity: 0 }), false);
  assert.equal(isOrderable({ isActive: true, stockStatus: "out_of_stock", quantity: null }), false);
  assert.equal(isOrderable({ isActive: true, stockStatus: "preorder", quantity: 5 }), false);
  // Березовий квас на тесті: вимкнений і не в наявності
  assert.equal(isOrderable({ isActive: false, stockStatus: "out_of_stock", quantity: 0 }), false);
  assert.equal(isOrderable({ isActive: false, stockStatus: "in_stock", quantity: 10 }), false);
  assert.equal(isOrderable(null), false);
  assert.equal(isOrderable(undefined), false);
});

test("повідомлення без технічних id", () => {
  assert.equal(unavailableMessage("Березовий квас"), "«Березовий квас» — немає в наявності. Приберіть товар з кошика.");
  assert.ok(!unavailableMessage(null).includes("cmo"));
});
