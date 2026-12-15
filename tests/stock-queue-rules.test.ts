import { test } from "node:test";
import assert from "node:assert/strict";
import { isRateLimited, quotaConfigFromEnv, startOfKyivDay, startOfKyivMonth, startOfNextKyivDay, stockEmailBudget } from "@/shared/stock-queue-rules";

const free = { dailyLimit: 100, monthlyLimit: 3000, dailyReserve: 30 };

test("бюджет розсилки: денний ліміт мінус запас для замовлень і входу", () => {
  assert.equal(stockEmailBudget({ today: 0, thisMonth: 0 }, free), 70);
  assert.equal(stockEmailBudget({ today: 65, thisMonth: 65 }, free), 5);
  assert.equal(stockEmailBudget({ today: 70, thisMonth: 70 }, free), 0);
  assert.equal(stockEmailBudget({ today: 90, thisMonth: 90 }, free), 0);
  // місячний ліміт: 3000 − 30×31 = 2070 на розсилку
  assert.equal(stockEmailBudget({ today: 0, thisMonth: 2060 }, free), 10);
  assert.equal(stockEmailBudget({ today: 0, thisMonth: 2070 }, free), 0);
});

test("1000 підписників при 70 листах на день — 15 днів, кожен день у межах ліміту", () => {
  let left = 1000, days = 0, month = 0;
  while (left > 0) {
    const n = Math.min(left, stockEmailBudget({ today: 0, thisMonth: month }, free));
    assert.ok(n > 0 && n <= 70);
    left -= n; month += n; days++;
  }
  assert.equal(days, 15);
});

test("налаштування з env, з безпечними значеннями за замовчуванням", () => {
  assert.deepEqual(quotaConfigFromEnv({}), free);
  assert.deepEqual(quotaConfigFromEnv({ RESEND_DAILY_LIMIT: "50", EMAIL_DAILY_RESERVE: "10", RESEND_MONTHLY_LIMIT: "x" }), { dailyLimit: 50, monthlyLimit: 3000, dailyReserve: 10 });
});

test("429 від Resend — «відклади на завтра», інші помилки — ні", () => {
  assert.equal(isRateLimited({ statusCode: 429, name: "daily_quota_exceeded" }), true);
  assert.equal(isRateLimited({ statusCode: null, name: "monthly_quota_exceeded" }), true);
  assert.equal(isRateLimited({ statusCode: 429 }), true);
  assert.equal(isRateLimited({ statusCode: 422, name: "validation_error" }), false);
  assert.equal(isRateLimited(null), false);
});

test("доба і місяць за київським часом", () => {
  // 15.12.2026 15:30 за Києвом (UTC+2) = 13:30 UTC
  const now = new Date("2026-12-15T13:30:00Z");
  assert.equal(startOfKyivDay(now).toISOString(), "2026-12-14T22:00:00.000Z");
  assert.equal(startOfNextKyivDay(now).toISOString(), "2026-12-15T22:00:00.000Z");
  assert.equal(startOfKyivMonth(now).toISOString(), "2026-11-30T22:00:00.000Z");
  // одразу після київської опівночі
  assert.equal(startOfKyivDay(new Date("2026-12-14T22:05:00Z")).toISOString(), "2026-12-14T22:00:00.000Z");
  // літній час (UTC+3)
  assert.equal(startOfKyivDay(new Date("2026-07-10T10:00:00Z")).toISOString(), "2026-07-09T21:00:00.000Z");
  assert.equal(startOfNextKyivDay(new Date("2026-10-24T22:00:00Z")).toISOString(), "2026-10-25T22:00:00.000Z"); // перехід на зимовий час
});
