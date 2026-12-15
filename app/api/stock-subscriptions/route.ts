import { NextRequest } from "next/server";
import { prisma } from "@/shared/db";
import { successResponse } from "@/shared/api-response";
import { accountErrorResponse, getAccountUser, requireAccountUser } from "@/shared/account";
import { stockSubscriptionSchema } from "@/validators/account.schema";
import { ValidationError } from "@/shared/errors";

/** «Повідомити, коли з'явиться»: один лист, коли товар повернеться в наявність. */
export async function POST(request: NextRequest) {
  try {
    const data = stockSubscriptionSchema.parse(await request.json());
    const product = await prisma.product.findFirst({
      where: { id: data.productId, isActive: true },
      select: { stockStatus: true },
    });
    if (!product) throw new ValidationError("Товар не знайдено");
    if (product.stockStatus === "in_stock") throw new ValidationError("Товар уже в наявності — можна замовляти");

    const user = await getAccountUser();
    await prisma.stockSubscription.upsert({
      where: { productId_email: { productId: data.productId, email: data.email } },
      update: { notifiedAt: null, attempts: 0, lastError: null, ...(user ? { userId: user.id } : {}) },
      create: { productId: data.productId, email: data.email, userId: user?.id },
    });
    return successResponse({ subscribed: true, message: `Повідомимо на ${data.email}, щойно товар з'явиться` });
  } catch (error) {
    return accountErrorResponse(error);
  }
}

/** Скасувати свою підписку (з кабінету). */
export async function DELETE(request: NextRequest) {
  try {
    const user = await requireAccountUser();
    const body = await request.json().catch(() => ({}));
    const id = typeof body.id === "string" ? body.id : "";
    if (!id) throw new ValidationError("Не вказано підписку");
    await prisma.stockSubscription.deleteMany({
      where: { id, OR: [{ userId: user.id }, { email: user.email.toLowerCase() }] },
    });
    return successResponse({ deleted: true });
  } catch (error) {
    return accountErrorResponse(error);
  }
}
