import { test } from "node:test";
import assert from "node:assert/strict";
import { addressSchema, profileSchema, stockSubscriptionSchema } from "@/validators/account.schema";
import { checkoutSchema } from "@/validators/checkout.schema";

const address = {
  recipientFirstName: "Анна", recipientLastName: "Коваль", recipientPhone: "+380 67 123 45 67",
  deliveryMethod: "nova_poshta_branch", cityRef: "city-ref", cityName: "Київ", warehouseRef: "wh-ref",
};

test("профіль: телефон нормалізується, порожній дозволено", () => {
  assert.equal(profileSchema.parse({ firstName: "Сергій", lastName: "Н", phone: "067 123 45 67" }).phone, "+380671234567");
  assert.equal(profileSchema.parse({ firstName: "Сергій", lastName: "Н", phone: "" }).phone, "");
  assert.equal(profileSchema.safeParse({ firstName: "", lastName: "Н" }).success, false);
  assert.equal(profileSchema.safeParse({ firstName: "С", lastName: "Н", phone: "12345" }).success, false);
});

test("адреса: відділення обов'язкове для відділення, адреса — для кур'єра", () => {
  assert.equal(addressSchema.parse(address).recipientPhone, "+380671234567");
  assert.equal(addressSchema.safeParse({ ...address, warehouseRef: undefined }).success, false);
  assert.equal(addressSchema.safeParse({ ...address, deliveryMethod: "nova_poshta_courier", warehouseRef: undefined }).success, false);
  assert.equal(addressSchema.safeParse({ ...address, deliveryMethod: "nova_poshta_courier", warehouseRef: undefined, courierAddress: "вул. Лісова, 1" }).success, true);
});

test("підписка на наявність: email у нижньому регістрі", () => {
  assert.equal(stockSubscriptionSchema.parse({ productId: "p1", email: " Test@Mail.COM " }).email, "test@mail.com");
  assert.equal(stockSubscriptionSchema.safeParse({ productId: "p1", email: "bad" }).success, false);
});

test("оформлення: окремий отримувач — лише ім'я разом із телефоном", () => {
  const order = {
    customerName: "Сергій Н", customerPhone: "+380671234567", deliveryMethod: "nova_poshta_branch",
    deliveryCity: "Київ", paymentMethod: "card_wayforpay", items: [{ productId: "p1", quantity: 1 }], idempotencyKey: "k1",
  };
  assert.equal(checkoutSchema.safeParse(order).success, true);
  const withRecipient = checkoutSchema.parse({ ...order, recipientName: "Анна Коваль", recipientPhone: "0501112233" });
  assert.equal(withRecipient.recipientPhone, "+380501112233");
  assert.equal(checkoutSchema.safeParse({ ...order, recipientName: "Анна Коваль" }).success, false);
  assert.equal(checkoutSchema.safeParse({ ...order, recipientPhone: "0501112233" }).success, false);
});
