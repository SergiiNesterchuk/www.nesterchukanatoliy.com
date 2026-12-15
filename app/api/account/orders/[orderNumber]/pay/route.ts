import { NextRequest } from "next/server";
import { prisma } from "@/shared/db";
import { successResponse } from "@/shared/api-response";
import { accountErrorResponse, orderByNumberWhere, requireAccountUser } from "@/shared/account";
import { NotFoundError } from "@/shared/errors";
import { OrderService } from "@/services/OrderService";

/** Оплатити неоплачене замовлення з кабінету (покупець увійшов, замовлення його). */
export async function POST(_request: NextRequest, { params }: { params: Promise<{ orderNumber: string }> }) {
  try {
    const user = await requireAccountUser();
    const { orderNumber } = await params;
    const order = await prisma.order.findFirst({ where: orderByNumberWhere(user, decodeURIComponent(orderNumber)) });
    if (!order) throw new NotFoundError("Order", orderNumber);
    const result = await OrderService.startRepayment(order);
    return successResponse({ ...result, orderNumber: order.publicOrderNumber || order.orderNumber });
  } catch (error) {
    return accountErrorResponse(error);
  }
}
