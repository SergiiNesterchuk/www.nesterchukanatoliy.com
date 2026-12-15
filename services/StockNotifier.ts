import { prisma } from "@/shared/db";
import { createLogger } from "@/shared/logger";
import { buildAbsoluteUrl } from "@/shared/url";
import { isOrderable } from "@/shared/stock-rules";
import {
  MAX_STOCK_EMAIL_ATTEMPTS, STOCK_EMAIL_CLAIM_TTL_MS,
  quotaConfigFromEnv, startOfKyivDay, startOfKyivMonth, startOfNextKyivDay, stockEmailBudget,
} from "@/shared/stock-queue-rules";
import { EmailService } from "@/services/EmailService";

const logger = createLogger("StockNotifier");

/** Після 429 від Resend розсилка стоїть до цього часу (зберігається в Settings). */
const PAUSE_KEY = "stock_email_paused_until";
/** Пауза між листами: Resend приймає не більше ~2 запитів на секунду. */
const SEND_GAP_MS = 700;

export interface StockQueueRunResult {
  sent: number;
  failed: number;
  deferred: boolean;   // зупинились через ліміт Resend (429) — продовжимо завтра
  budget: number;      // скільки листів дозволяв бюджет на початку запуску
  pausedUntil?: Date;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function pausedUntil(now: Date): Promise<Date | null> {
  const row = await prisma.settings.findUnique({ where: { key: PAUSE_KEY } });
  const until = row ? new Date(row.value) : null;
  return until && until > now ? until : null;
}

async function pauseUntilTomorrow(now: Date): Promise<Date> {
  const until = startOfNextKyivDay(now);
  await prisma.settings.upsert({
    where: { key: PAUSE_KEY },
    update: { value: until.toISOString() },
    create: { key: PAUSE_KEY, value: until.toISOString() },
  });
  return until;
}

/**
 * Черга листів «товар з'явився».
 * - За день іде не більше бюджету (ліміт Resend мінус запас для листів про замовлення і вхід); решта — наступного дня.
 * - 429 від Resend — зупинка до завтра, без помилки; підписка лишається в черзі.
 * - Товар знову зник з наявності — решті не відправляємо, вони лишаються підписаними.
 * - Кожна підписка отримує лист один раз: перед відправкою підписка «займається» атомарно.
 * Викликається, коли товар повертається в наявність, і щогодини (instrumentation.ts).
 */
export async function processStockQueue(now = new Date()): Promise<StockQueueRunResult> {
  const result: StockQueueRunResult = { sent: 0, failed: 0, deferred: false, budget: 0 };

  const paused = await pausedUntil(now);
  if (paused) return { ...result, deferred: true, pausedUntil: paused };

  const [today, thisMonth] = await Promise.all([
    prisma.stockSubscription.count({ where: { notifiedAt: { gte: startOfKyivDay(now) } } }),
    prisma.stockSubscription.count({ where: { notifiedAt: { gte: startOfKyivMonth(now) } } }),
  ]);
  result.budget = stockEmailBudget({ today, thisMonth }, quotaConfigFromEnv());
  if (result.budget === 0) return result;

  // Черга: найстаріші підписки на товари, які зараз можна замовити
  const queue = await prisma.stockSubscription.findMany({
    where: {
      notifiedAt: null,
      attempts: { lt: MAX_STOCK_EMAIL_ATTEMPTS },
      product: { isActive: true, stockStatus: "in_stock", OR: [{ quantity: null }, { quantity: { gt: 0 } }] },
    },
    orderBy: { createdAt: "asc" },
    take: result.budget,
    select: { id: true, email: true, productId: true },
  });

  for (const sub of queue) {
    // Наявність перевіряємо перед кожним листом: товар міг знову закінчитись посеред черги
    const product = await prisma.product.findUnique({
      where: { id: sub.productId },
      select: { name: true, slug: true, price: true, stockStatus: true, isActive: true, quantity: true, images: { orderBy: { sortOrder: "asc" }, take: 1 } },
    });
    if (!isOrderable(product) || !product) continue;

    const claimed = await prisma.stockSubscription.updateMany({
      where: {
        id: sub.id,
        notifiedAt: null,
        OR: [{ sendingAt: null }, { sendingAt: { lt: new Date(Date.now() - STOCK_EMAIL_CLAIM_TTL_MS) } }],
      },
      data: { sendingAt: new Date() },
    });
    if (claimed.count === 0) continue; // уже надіслано або відправляє інший процес

    const sendResult = await EmailService.sendBackInStock(sub.email, {
      name: product.name,
      url: buildAbsoluteUrl(`/${product.slug}/`),
      price: product.price,
      imageUrl: product.images[0]?.url ?? null,
    });

    if (sendResult.status === "sent") {
      result.sent++;
      await prisma.stockSubscription.update({ where: { id: sub.id }, data: { notifiedAt: new Date(), sendingAt: null, lastError: null } });
    } else if (sendResult.status === "rate_limited") {
      await prisma.stockSubscription.update({ where: { id: sub.id }, data: { sendingAt: null } });
      result.deferred = true;
      result.pausedUntil = await pauseUntilTomorrow(now);
      break;
    } else {
      result.failed++;
      await prisma.stockSubscription.update({
        where: { id: sub.id },
        data: { sendingAt: null, attempts: { increment: 1 }, lastError: (sendResult.error || "").substring(0, 500) },
      });
    }
    await sleep(SEND_GAP_MS);
  }

  const pending = await prisma.stockSubscription.count({
    where: { notifiedAt: null, attempts: { lt: MAX_STOCK_EMAIL_ATTEMPTS }, product: { isActive: true, stockStatus: "in_stock" } },
  });
  logger.info("Stock queue run", { ...result, pendingInStock: pending });
  return result;
}

/** Не запускати дві розсилки одночасно в одному процесі. */
let running: Promise<StockQueueRunResult> | null = null;
export function runStockQueue(): Promise<StockQueueRunResult> {
  if (!running) running = processStockQueue().finally(() => { running = null; });
  return running;
}
