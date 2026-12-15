import { NextRequest } from "next/server";
import { prisma } from "@/shared/db";
import { successResponse, errorResponse } from "@/shared/api-response";
import { NotFoundError, ValidationError } from "@/shared/errors";
import { verifyOrderToken } from "@/shared/order-token";
import { OrderService } from "@/services/OrderService";

/**
 * Оплатити ще раз зі сторінки результату, без входу.
 * Потрібен токен замовлення, який отримав лише браузер, що оформив замовлення.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ orderNumber: string }> }) {
  try {
    const orderNumber = decodeURIComponent((await params).orderNumber);
    const body = await request.json().catch(() => ({}));
    if (!verifyOrderToken(orderNumber, typeof body.t === "string" ? body.t : null)) {
      throw new ValidationError("Посилання на оплату недійсне. Оплатіть в особистому кабінеті або напишіть нам у Viber.");
    }
    const order = await prisma.order.findFirst({ where: { OR: [{ orderNumber }, { publicOrderNumber: orderNumber }] } });
    if (!order) throw new NotFoundError("Order", orderNumber);
    const result = await OrderService.startRepayment(order);
    return successResponse({ ...result, orderNumber: order.publicOrderNumber || order.orderNumber });
  } catch (error) {
    return errorResponse(error);
  }
}
