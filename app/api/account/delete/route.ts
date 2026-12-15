import { NextRequest } from "next/server";
import { prisma } from "@/shared/db";
import { successResponse } from "@/shared/api-response";
import { accountErrorResponse, ordersWhereForUser, requireAccountUser } from "@/shared/account";
import { ValidationError } from "@/shared/errors";
import { createLogger } from "@/shared/logger";

const logger = createLogger("AccountDelete");

/**
 * Видалити акаунт покупця. Замовлення лишаються в магазині (облік, KeyCRM), але відв'язуються
 * від акаунта і більше не показуються в кабінеті, навіть якщо зайти з тим самим email.
 * Профіль, адреси, обране й підписки на наявність видаляються.
 */
export async function POST(request: NextRequest) {
  try {
    const user = await requireAccountUser();
    const body = await request.json().catch(() => ({}));
    if (body.confirm !== "ВИДАЛИТИ") throw new ValidationError("Щоб підтвердити, введіть слово ВИДАЛИТИ");

    const now = new Date();
    const [orders] = await prisma.$transaction([
      prisma.order.updateMany({ where: ordersWhereForUser(user), data: { userId: null, accountUnlinkedAt: now } }),
      prisma.stockSubscription.deleteMany({ where: { OR: [{ userId: user.id }, { email: user.email.toLowerCase() }] } }),
      // Каскадом видаляються сесії, Google-прив'язка, адреси, обране
      prisma.user.delete({ where: { id: user.id } }),
    ]);

    logger.info("Account deleted", { userId: user.id, unlinkedOrders: orders.count });
    return successResponse({ deleted: true, unlinkedOrders: orders.count });
  } catch (error) {
    return accountErrorResponse(error);
  }
}
