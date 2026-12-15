import { NextRequest } from "next/server";
import { prisma } from "@/shared/db";
import { successResponse } from "@/shared/api-response";
import { accountErrorResponse, orderByNumberWhere, requireAccountUser } from "@/shared/account";
import { amountToPay, canPayOrder } from "@/shared/account-rules";
import { ValidationError, NotFoundError } from "@/shared/errors";
import { OrderService } from "@/services/OrderService";
import { isMockPayments } from "@/shared/features";

/**
 * Оплатити неоплачене замовлення з кабінету: та сама сесія WayForPay, що й при оформленні
 * (для накладеного платежу — аванс). У тестовому режимі оплата зараховується автоматично.
 */
export async function POST(_request: NextRequest, { params }: { params: Promise<{ orderNumber: string }> }) {
  try {
    const user = await requireAccountUser();
    const { orderNumber } = await params;
    const order = await prisma.order.findFirst({ where: orderByNumberWhere(user, decodeURIComponent(orderNumber)) });
    if (!order) throw new NotFoundError("Order", orderNumber);
    if (!canPayOrder(order)) throw new ValidationError("Це замовлення не потребує оплати");

    const amount = amountToPay(order);
    const override = amount < order.total ? amount : undefined;

    if (isMockPayments) {
      await OrderService.applyMockPayment(order.id, override);
      return successResponse({ testMode: true, orderNumber: order.publicOrderNumber || order.orderNumber });
    }

    const payment = await OrderService.createPaymentForOrder(order.id, override);
    const formFields = payment ? (payment as unknown as Record<string, unknown>).formFields : null;
    if (!payment || !formFields) throw new ValidationError("Онлайн-оплата тимчасово недоступна. Зв'яжіться з нами.");

    return successResponse({ testMode: false, payment: { url: payment.paymentUrl, formFields } });
  } catch (error) {
    return accountErrorResponse(error);
  }
}
