/**
 * Інтеграційний тест черги «товар з'явився» на справжній (порожній, тестовій) базі.
 * Запуск: TEST_DATABASE_URL=postgresql://... npm test — без TEST_DATABASE_URL тест пропускається.
 * Відправка листа замінена заглушкою — Resend не викликається.
 */
import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";

const url = process.env.TEST_DATABASE_URL;
const skip = !url && "TEST_DATABASE_URL не задано";
if (url) {
  process.env.DATABASE_URL = url;
  process.env.RESEND_DAILY_LIMIT = "33"; // бюджет розсилки: 33 − 30 = 3 листи на день
  process.env.EMAIL_DAILY_RESERVE = "30";
}

type Mod = {
  prisma: typeof import("@/shared/db").prisma;
  processStockQueue: typeof import("@/services/StockNotifier").processStockQueue;
  EmailService: typeof import("@/services/EmailService").EmailService;
};
let m: Mod;
const sent: string[] = [];
let behaviour: (email: string) => Promise<{ status: "sent" | "rate_limited" | "failed"; error?: string }> = async () => ({ status: "sent" });
const DAY = 86400000;

before(async () => {
  if (skip) return;
  const { prisma } = await import("@/shared/db");
  const { processStockQueue } = await import("@/services/StockNotifier");
  const { EmailService } = await import("@/services/EmailService");
  m = { prisma, processStockQueue, EmailService };
  EmailService.sendBackInStock = async (to: string) => {
    const r = await behaviour(to);
    if (r.status === "sent") sent.push(to);
    return r;
  };
});

beforeEach(async () => {
  if (skip) return;
  sent.length = 0;
  behaviour = async () => ({ status: "sent" });
  await m.prisma.stockSubscription.deleteMany();
  await m.prisma.settings.deleteMany({ where: { key: "stock_email_paused_until" } });
  await m.prisma.product.deleteMany();
  await m.prisma.category.deleteMany();
  const cat = await m.prisma.category.create({ data: { name: "Тест", slug: "test" } });
  await m.prisma.product.create({ data: { id: "p1", sku: "S1", name: "Оцет", slug: "otset", price: 28000, categoryId: cat.id, stockStatus: "in_stock" } });
  for (let i = 1; i <= 5; i++) {
    await m.prisma.stockSubscription.create({ data: { productId: "p1", email: `u${i}@test.local`, createdAt: new Date(Date.now() - (10 - i) * 1000) } });
  }
});

const notified = async () => m.prisma.stockSubscription.count({ where: { notifiedAt: { not: null } } });

test("денний бюджет: 3 сьогодні, решта 2 — наступного дня, у порядку підписки", { skip }, async () => {
  const now = new Date();
  const r1 = await m.processStockQueue(now);
  assert.equal(r1.sent, 3);
  assert.deepEqual(sent, ["u1@test.local", "u2@test.local", "u3@test.local"]);
  const r2 = await m.processStockQueue(now);
  assert.equal(r2.sent, 0, "того ж дня більше не шлемо");
  const r3 = await m.processStockQueue(new Date(now.getTime() + DAY));
  assert.equal(r3.sent, 2);
  assert.equal(await notified(), 5);
  assert.equal(new Set(sent).size, 5, "кожен отримав рівно один лист");
});

test("429 від Resend — пауза до завтра, без помилки; підписка лишається в черзі", { skip }, async () => {
  let calls = 0;
  behaviour = async () => (++calls === 2 ? { status: "rate_limited" } : { status: "sent" });
  const now = new Date();
  const r1 = await m.processStockQueue(now);
  assert.equal(r1.sent, 1);
  assert.equal(r1.failed, 0);
  assert.equal(r1.deferred, true);
  const u2 = await m.prisma.stockSubscription.findFirst({ where: { email: "u2@test.local" } });
  assert.equal(u2?.notifiedAt, null);
  assert.equal(u2?.attempts, 0, "429 не рахується як невдала спроба");
  assert.equal(u2?.sendingAt, null);
  const r2 = await m.processStockQueue(new Date(now.getTime() + 60 * 60 * 1000));
  assert.equal(r2.sent, 0, "до завтра стоїмо");
  assert.equal(r2.deferred, true);
  const r3 = await m.processStockQueue(new Date(now.getTime() + DAY));
  assert.equal(r3.sent, 3);
  assert.deepEqual(sent, ["u1@test.local", "u2@test.local", "u3@test.local", "u4@test.local"]);
});

test("товар знову зник посеред черги — решті не відправляємо, вони лишаються підписаними", { skip }, async () => {
  behaviour = async () => {
    await m.prisma.product.update({ where: { id: "p1" }, data: { stockStatus: "out_of_stock" } });
    return { status: "sent" };
  };
  const r = await m.processStockQueue(new Date());
  assert.equal(r.sent, 1);
  assert.equal(await m.prisma.stockSubscription.count({ where: { notifiedAt: null } }), 4);
  // Товар повернувся — черга продовжується з тими, хто чекав
  behaviour = async () => ({ status: "sent" });
  await m.prisma.product.update({ where: { id: "p1" }, data: { stockStatus: "in_stock" } });
  const r2 = await m.processStockQueue(new Date(Date.now() + DAY));
  assert.equal(r2.sent, 3);
  assert.deepEqual(sent, ["u1@test.local", "u2@test.local", "u3@test.local", "u4@test.local"]);
});

test("два одночасні запуски — кожна людина отримує лист один раз", { skip }, async () => {
  process.env.RESEND_DAILY_LIMIT = "40"; // бюджет 10 — більше за кількість підписок
  try {
    const [a, b] = await Promise.all([m.processStockQueue(new Date()), m.processStockQueue(new Date())]);
    assert.equal(a.sent + b.sent, 5);
    assert.equal(sent.length, 5);
    assert.equal(new Set(sent).size, 5);
  } finally {
    process.env.RESEND_DAILY_LIMIT = "33";
  }
});

test("інша помилка — спроба рахується; після 5 спроб адресу пропускаємо", { skip }, async () => {
  behaviour = async (email) => (email === "u1@test.local" ? { status: "failed", error: "bad address" } : { status: "sent" });
  process.env.RESEND_DAILY_LIMIT = "40";
  try {
    for (let d = 0; d < 6; d++) await m.processStockQueue(new Date(Date.now() + d * DAY));
    const u1 = await m.prisma.stockSubscription.findFirst({ where: { email: "u1@test.local" } });
    assert.equal(u1?.attempts, 5);
    assert.equal(u1?.notifiedAt, null);
    assert.equal(u1?.lastError, "bad address");
    assert.equal(sent.length, 4);
  } finally {
    process.env.RESEND_DAILY_LIMIT = "33";
  }
});
