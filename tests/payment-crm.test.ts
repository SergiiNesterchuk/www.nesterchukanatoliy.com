/**
 * Оплата на сайті ↔ оплата в KeyCRM (випадок K-5585): повтори, без дублів, без «кошти повернено»
 * з KeyCRM, сповіщення зі збігами «можливо, помилка в номері телефону».
 * Без БД і мережі: репозиторій і клієнт KeyCRM замінені заглушками.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PAYMENT_RETRY_DELAYS_MIN, MAX_PAYMENT_SYNC_RETRIES, paymentRetryDelayMs, isRetryDue,
  summarizeKeycrmPayments, decidePaymentWrite, decidePaymentStatusFromKeycrm, expectedPaidUAH,
  phonesLookAlike, sameFullName, findContactMatches,
} from "@/shared/payment-crm-rules";
import { IntegrationError } from "@/shared/errors";

const MIN = 60 * 1000;

test("черга оплат: паузи ростуть від хвилин до доби, ~4,7 доби сумарно", () => {
  assert.equal(paymentRetryDelayMs(0), 1 * MIN);
  assert.equal(paymentRetryDelayMs(5), 40 * MIN);
  assert.equal(paymentRetryDelayMs(8), 240 * MIN);
  assert.equal(paymentRetryDelayMs(99), 1440 * MIN);
  for (let i = 1; i < PAYMENT_RETRY_DELAYS_MIN.length; i++) assert.ok(PAYMENT_RETRY_DELAYS_MIN[i] >= PAYMENT_RETRY_DELAYS_MIN[i - 1]);
  const totalHours = PAYMENT_RETRY_DELAYS_MIN.reduce((a, b) => a + b, 0) / 60;
  assert.ok(totalHours > 100 && totalHours < 120, `сумарно ${totalHours} год`);
  assert.equal(MAX_PAYMENT_SYNC_RETRIES, PAYMENT_RETRY_DELAYS_MIN.length);
});

test("черга оплат: пауза рахується від останньої спроби", () => {
  const now = new Date("2026-12-13T21:00:00Z");
  assert.equal(isRetryDue(0, null, now), true);
  assert.equal(isRetryDue(3, new Date(now.getTime() - 9 * MIN), now), false);  // треба 10 хв
  assert.equal(isRetryDue(3, new Date(now.getTime() - 10 * MIN), now), true);
  assert.equal(isRetryDue(9, new Date(now.getTime() - 7 * 60 * MIN), now), false); // треба 8 год
});

// Замовлення 4725 у KeyCRM після скасування менеджером (K-5585)
const k5585Canceled = {
  status_group_id: 6,
  payments: [{ id: 4686, status: "canceled", amount: 780, description: "WayForPay інвойс створено. Замовлення сайту: K-5585. Очікує оплати." }],
};

test("K-5585: скасування в KeyCRM не ставить «Кошти повернено» оплаченому на сайті замовленню", () => {
  assert.equal(decidePaymentStatusFromKeycrm({
    sitePaymentStatus: "paid", orderTotal: 78000, keycrmPaymentStatus: "not_paid", payments: k5585Canceled.payments,
  }), null);
  // Навіть якщо KeyCRM прямо каже «refunded» — повернення підтверджує лише WayForPay
  assert.equal(decidePaymentStatusFromKeycrm({
    sitePaymentStatus: "paid", orderTotal: 78000, keycrmPaymentStatus: "refunded", payments: k5585Canceled.payments,
  }), null);
  assert.equal(decidePaymentStatusFromKeycrm({
    sitePaymentStatus: "partial_paid", orderTotal: 78000, keycrmPaymentStatus: "not_paid", payments: k5585Canceled.payments,
  }), null);
  // Неоплачене й скасоване — як і раніше «платіж скасовано»
  assert.deepEqual(decidePaymentStatusFromKeycrm({
    sitePaymentStatus: "pending", orderTotal: 78000, keycrmPaymentStatus: "not_paid", payments: k5585Canceled.payments,
  }), { paymentStatus: "cancelled", message: "Платіж скасовано (оплати не було)" });
  // Оплата з KeyCRM, як і раніше, підтягується
  assert.equal(decidePaymentStatusFromKeycrm({
    sitePaymentStatus: "pending", orderTotal: 78000, keycrmPaymentStatus: "paid", payments: [{ status: "paid", amount: 780 }],
  })?.paymentStatus, "paid");
});

test("K-5585: в скасоване в KeyCRM замовлення оплату сам сайт не дописує — лише сповіщення", () => {
  const summary = summarizeKeycrmPayments(k5585Canceled, "530036");
  assert.deepEqual(summary, { paidUAH: 0, orderCanceled: true, ourPaymentCanceled: false });
  assert.equal(decidePaymentWrite(summary, 780).action, "manual");

  // Нашу оплату (з ID транзакції WayForPay) хтось скасував у KeyCRM — теж не відновлюємо самі
  const ours = summarizeKeycrmPayments({ status_group_id: 1, payments: [{ id: 1, status: "canceled", amount: 780, description: "WayForPay: 530036. Замовлення сайту: K-5585" }] }, "530036");
  assert.equal(decidePaymentWrite(ours, 780).action, "manual");

  // Звичайне замовлення без оплати — дописуємо; з оплатою — пропуск (ідемпотентність)
  assert.equal(decidePaymentWrite(summarizeKeycrmPayments({ status_group_id: 1, payments: [{ id: 2, status: "not_paid", amount: 780 }] }), 780).action, "write");
  assert.equal(decidePaymentWrite(summarizeKeycrmPayments({ status_group_id: 4, payments: [{ id: 3, status: "paid", amount: 780 }] }), 780).action, "skip");

  assert.equal(expectedPaidUAH({ total: 78000, prepaymentAmount: null, paymentPurpose: "full_payment", paymentStatus: "paid" }), 780);
  assert.equal(expectedPaidUAH({ total: 98000, prepaymentAmount: 20000, paymentPurpose: "cod_prepayment", paymentStatus: "partial_paid" }), 200);
});

// ---------------------------------------------------------------------------
// Синхронізація оплати: 404 від KeyCRM → повтор, без дублів
// ---------------------------------------------------------------------------

type Order = Record<string, unknown> & { id: string; keycrmSyncStatus: string; keycrmSyncRetries: number; keycrmSyncError: string | null };

async function setupService(keycrm: { payments: Array<{ id: number; status: string; amount: number; description?: string }>; status_group_id: number; notFoundTimes: number }) {
  const { OrderRepository } = await import("@/repositories/OrderRepository");
  const { KeyCRMService } = await import("@/services/KeyCRMService");
  const order: Order = {
    id: "o-5585", orderNumber: "K-5585", publicOrderNumber: "K-5585", paymentStatus: "paid", paymentPurpose: "full_payment",
    paymentMethod: "card_wayforpay", total: 78000, prepaymentAmount: null, externalPaymentId: "530036",
    keycrmOrderId: "4725", keycrmPaymentId: null, keycrmSyncStatus: "failed", keycrmSyncRetries: 1, keycrmSyncError: "404",
    updatedAt: new Date(0),
  };
  OrderRepository.findById = (async () => ({ ...order })) as unknown as typeof OrderRepository.findById;
  OrderRepository.updateKeycrmSync = (async (_id: string, data: Record<string, unknown>) => {
    for (const [k, v] of Object.entries(data)) {
      if (k === "keycrmSyncRetries") order.keycrmSyncRetries += (v as { increment: number }).increment;
      else order[k] = v;
    }
    return order;
  }) as unknown as typeof OrderRepository.updateKeycrmSync;

  const calls: string[] = [];
  const service = new KeyCRMService();
  (service as unknown as { client: { request: (m: string, e: string, b?: unknown) => Promise<unknown> } }).client = {
    request: async (method: string, endpoint: string, body?: unknown) => {
      calls.push(`${method} ${endpoint}`);
      await new Promise((r) => setTimeout(r, 5));
      if (method === "GET") {
        if (keycrm.notFoundTimes > 0) {
          keycrm.notFoundTimes--;
          throw new IntegrationError("KeyCRM", "API returned 404", { status: 404, isRetryable: false });
        }
        return { ...keycrm, payments: keycrm.payments.map((p) => ({ ...p })) };
      }
      if (method === "POST") {
        const p = { id: 9000 + keycrm.payments.length, ...(body as { status: string; amount: number; description: string }) };
        keycrm.payments.push(p);
        return { id: p.id };
      }
      if (method === "PUT") {
        const id = Number(endpoint.split("/").pop());
        const p = keycrm.payments.find((x) => x.id === id);
        if (p) Object.assign(p, body);
        return {};
      }
      return {};
    },
  };
  // Паузи на 404 у тесті не чекаємо
  (service as unknown as { getOrderWithPayments: unknown }).getOrderWithPayments = async function (this: { client: { request: (m: string, e: string) => Promise<unknown> } }, id: string) {
    return this.client.request("GET", `/order/${id}?include=payments`);
  };
  return { service, order, keycrm, calls };
}

test("K-5585: KeyCRM ще віддає 404 — оплата не губиться: помилка й повтор, потім одна оплата", async () => {
  const { service, order, keycrm, calls } = await setupService({ payments: [{ id: 4686, status: "not_paid", amount: 780 }], status_group_id: 1, notFoundTimes: 1 });

  await service.syncPaymentToKeyCRM("o-5585");
  assert.equal(order.keycrmSyncStatus, "failed");       // піде в чергу автоповторів
  assert.equal(order.keycrmSyncRetries, 2);
  assert.ok(!calls.some((c) => c.startsWith("POST") || c.startsWith("PUT")), "на 404 нічого не пишемо наосліп");

  await service.syncPaymentToKeyCRM("o-5585");
  assert.equal(order.keycrmSyncStatus, "synced");
  assert.equal(keycrm.payments.filter((p) => p.status === "paid").length, 1);
  assert.equal(keycrm.payments.length, 1, "оновили наявну not_paid, нову не додавали");

  // Повтор після успіху — нічого не змінює
  calls.length = 0;
  await service.syncPaymentToKeyCRM("o-5585");
  assert.deepEqual(calls, ["GET /order/4725?include=payments"]);
});

test("одночасні колбек, автоповтор і звірка — лише одна нова оплата в KeyCRM", async () => {
  const { service, keycrm, calls } = await setupService({ payments: [], status_group_id: 1, notFoundTimes: 0 });
  await Promise.all([service.syncPaymentToKeyCRM("o-5585"), service.syncPaymentToKeyCRM("o-5585"), service.syncPaymentToKeyCRM("o-5585")]);
  assert.equal(calls.filter((c) => c.startsWith("POST")).length, 1);
  assert.equal(keycrm.payments.length, 1);
  assert.equal(keycrm.payments[0].status, "paid");
  assert.match(String(keycrm.payments[0].description), /530036/);
});

// ---------------------------------------------------------------------------
// «Можливо, клієнт помилився номером»
// ---------------------------------------------------------------------------

test("схожі номери: одна-дві цифри або переставлені сусідні", () => {
  assert.equal(phonesLookAlike("+380675254604", "+380675254640"), true); // переставлені
  assert.equal(phonesLookAlike("+380675254604", "+380675254704"), true); // одна цифра
  assert.equal(phonesLookAlike("0675254604", "+380675254604"), false);   // той самий номер
  assert.equal(phonesLookAlike("+380675254604", "+380991112233"), false);
  assert.equal(sameFullName("Горб Людмила", "людмила горб"), true);
  assert.equal(sameFullName("Горб Людмила Іванівна", "Людмила Горб"), true);
  assert.equal(sameFullName("Горб Людмила", "Горб Олена"), false);
});

const paidOrder = {
  customerName: "Горб Людмила", customerPhone: "+380675254604", customerEmail: "ludmila.gorb@gmail.com",
  deliveryCity: "Київ", deliveryBranchRef: "ref-63174", deliveryBranchName: "Поштомат №63174",
};

test("помилка в номері: знаходимо клієнта за ім'ям, email, відділенням і схожим номером", () => {
  const matches = findContactMatches(paidOrder, [
    // раніше та сама клієнтка з правильним номером і в той самий поштомат
    { source: "сайт K-5501", name: "Людмила Горб", phone: "+380675254640", email: null, city: "Київ", branchRef: "ref-63174" },
    // той самий email, інший номер
    { source: "KeyCRM клієнт #120", name: "Л. Горб", phone: "+380501112233", email: "Ludmila.Gorb@gmail.com" },
    // те саме ім'я, інше місто — слабкий збіг
    { source: "сайт K-4000", name: "Горб Людмила", phone: "+380931234567", city: "Львів" },
    // лише той самий поштомат — не збіг
    { source: "сайт K-4100", name: "Іван Петренко", phone: "+380631234567", branchRef: "ref-63174" },
    // той самий номер — це не «помилка в номері»
    { source: "сайт K-5585", name: "Горб Людмила", phone: "+380675254604" },
  ]);
  assert.deepEqual(matches.map((m) => m.source), ["сайт K-5501", "KeyCRM клієнт #120", "сайт K-4000"]);
  assert.equal(matches[0].strong, true);
  assert.deepEqual(matches[0].reasons, ["схожий номер (відрізняється 1–2 цифрами)", "те саме ім'я та прізвище", "те саме відділення/поштомат НП"]);
  assert.ok(matches[1].reasons.includes("той самий email"));
  assert.equal(matches[2].strong, false);
});

test("сповіщення в Telegram: номер, сума, що оплата є, проблема, збіги і підказка про номер", async () => {
  const { formatPaidOrderCrmAlert } = await import("@/services/PaymentCrmAlert");
  const order = {
    id: "o-5585", orderNumber: "K-5585", publicOrderNumber: "K-5585", ...paidOrder, deliveryAddress: null,
    total: 78000, prepaymentAmount: null, paymentStatus: "paid", externalPaymentId: "530036",
    keycrmOrderId: "4725", keycrmSyncError: null, createdAt: new Date("2026-12-13T20:21:58Z"),
  };
  const matches = findContactMatches(paidOrder, [{ source: "сайт K-5501", name: "Людмила Горб", phone: "+380675254640", branchRef: "ref-63174" }]);
  const text = formatPaidOrderCrmAlert({
    order, kind: "mismatch", reason: "у KeyCRM оплата «не оплачено» (очікувалось 780 грн)",
    paidAmount: 78000, paidAt: new Date("2026-12-13T20:23:47Z"), matches, phoneOwner: null,
  });
  assert.match(text, /K-5585/);
  assert.match(text, /Оплата Є: 780 грн через WayForPay \(транзакція 530036\)/);
  assert.match(text, /KeyCRM: #4725/);
  assert.match(text, /Проблема: у KeyCRM оплата «не оплачено»/);
  assert.match(text, /сайт K-5501: \+380 67 525 46 40 — схожий номер/);
  assert.match(text, /Можливо, клієнт помилився в номері телефону/);

  const noMatches = formatPaidOrderCrmAlert({ order, kind: "manual", reason: "замовлення скасоване в KeyCRM", paidAmount: 78000, paidAt: null, matches: [], phoneOwner: null });
  assert.match(noMatches, /Сайт нічого не змінює в KeyCRM/);
  assert.match(noMatches, /Схожих клієнтів .* не знайдено/);
  assert.doesNotMatch(noMatches, /помилився в номері/);
});
