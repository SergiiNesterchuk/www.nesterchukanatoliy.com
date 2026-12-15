import { prisma } from "@/shared/db";
import { createLogger } from "@/shared/logger";
import { buildAbsoluteUrl } from "@/shared/url";
import { EmailService } from "@/services/EmailService";

const logger = createLogger("StockNotifier");

/**
 * Товар повернувся в наявність — надіслати по одному листу всім, хто просив повідомити.
 * Після листа підписка позначається notifiedAt; наступного разу треба підписатися знову.
 */
export async function notifyBackInStock(productId: string): Promise<{ sent: number; failed: number }> {
  const product = await prisma.product.findUnique({
    where: { id: productId },
    select: { name: true, slug: true, price: true, stockStatus: true, isActive: true, images: { orderBy: { sortOrder: "asc" }, take: 1 } },
  });
  if (!product || !product.isActive || product.stockStatus !== "in_stock") return { sent: 0, failed: 0 };

  const subscriptions = await prisma.stockSubscription.findMany({ where: { productId, notifiedAt: null } });
  const url = buildAbsoluteUrl(`/${product.slug}/`);
  let sent = 0;
  let failed = 0;

  for (const sub of subscriptions) {
    const ok = await EmailService.sendBackInStock(sub.email, {
      name: product.name,
      url,
      price: product.price,
      imageUrl: product.images[0]?.url ?? null,
    });
    if (ok) {
      sent++;
      await prisma.stockSubscription.update({ where: { id: sub.id }, data: { notifiedAt: new Date() } });
    } else {
      failed++;
    }
  }

  logger.info("Back-in-stock notifications", { productId, sent, failed });
  return { sent, failed };
}
