import { NextRequest, NextResponse } from "next/server";
import { buildAbsoluteUrl } from "@/shared/url";
import { createLogger } from "@/shared/logger";
import { returnHintFromWayForPay } from "@/shared/checkout-result";
import { verifyOrderToken } from "@/shared/order-token";

const logger = createLogger("PaymentReturn");

/**
 * Куди повернути покупця після WayForPay. transactionStatus з повернення — лише підказка
 * для сторінки результату (статус оплати в БД встановлює колбек), токен — щоб показати кнопку «Оплатити».
 */
function successUrl(orderRef: string, token: string | null, transactionStatus: string | null, cameBackWithoutStatus = false): string {
  if (!orderRef) return buildAbsoluteUrl("/checkout/success");
  const params = new URLSearchParams({ order: orderRef });
  if (token && verifyOrderToken(orderRef, token)) params.set("t", token);
  const hint = returnHintFromWayForPay(transactionStatus, cameBackWithoutStatus);
  if (hint) params.set("status", hint);
  return buildAbsoluteUrl(`/checkout/success?${params.toString()}`);
}

/** WayForPay redirects user back via POST to returnUrl. */
export async function POST(request: NextRequest) {
  let orderRef = request.nextUrl.searchParams.get("order") || "";
  const token = request.nextUrl.searchParams.get("t");
  let transactionStatus: string | null = null;
  let fields: string[] = [];
  try {
    const formData = await request.formData();
    fields = [...new Set(formData.keys())];
    const bodyOrder = formData.get("orderReference") as string;
    if (bodyOrder && !orderRef) orderRef = bodyOrder;
    transactionStatus = (formData.get("transactionStatus") as string) || null;
  } catch { /* Not form data */ }

  // Без статусу транзакції — покупець скасував оплату на сторінці WayForPay
  logger.info("Payment return POST", { orderRef, transactionStatus, fields });
  return NextResponse.redirect(successUrl(orderRef, token, transactionStatus, !transactionStatus), 303);
}

export async function GET(request: NextRequest) {
  const order = request.nextUrl.searchParams.get("order") || "";
  logger.info("Payment return GET", { order });
  return NextResponse.redirect(successUrl(order, request.nextUrl.searchParams.get("t"), null), 302);
}
