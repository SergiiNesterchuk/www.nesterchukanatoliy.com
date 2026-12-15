import type { Metadata } from "next";
import Link from "next/link";
import { CheckCircle, Clock, XCircle, Package, CreditCard, RotateCcw, MessageCircle } from "lucide-react";
import { prisma } from "@/shared/db";
import { OrderCopyButton } from "./OrderCopyButton";
import { PaymentStatusWatcher } from "./PaymentStatusWatcher";
import { PayOrderButton } from "@/components/account/PayOrderButton";
import { checkoutResultState, PAYMENT_CONFIRM_WAIT_MS, type CheckoutResultState, type ReturnHint } from "@/shared/checkout-result";
import { verifyOrderToken } from "@/shared/order-token";
import { canPayOrder } from "@/shared/account-rules";
import { buildViberUrl, formatPhoneDisplay } from "@/shared/viber";
import { getAccountUser, orderByNumberWhere } from "@/shared/account";

export const metadata: Metadata = {
  title: "Замовлення прийнято",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

const FALLBACK_MESSAGE = "Замовлення прийнято! Наш менеджер зв'яжеться з вами найближчим часом.";
const DEFAULT_VIBER_PHONE = "0930003008";

/** Підставити шаблонні змінні в текст */
function renderTemplate(template: string, vars: Record<string, string>): string {
  let result = template;
  for (const [key, value] of Object.entries(vars)) {
    result = result.replaceAll(`{${key}}`, value || "");
  }
  // Видалити залишкові невідомі змінні типу {unknownVar}
  result = result.replace(/\{[a-zA-Z]+\}/g, "");
  return result.trim();
}

function formatAmount(kopiyky: number): string {
  const uah = kopiyky / 100;
  return Number.isInteger(uah) ? `${uah}` : uah.toFixed(2);
}

/** Номер для Viber — той самий, що в шапці сайту. */
async function viberPhone(): Promise<string> {
  const row = await prisma.settings.findUnique({ where: { key: "topbar_phone" } }).catch(() => null);
  return row?.value?.trim() || DEFAULT_VIBER_PHONE;
}

function overdueSince(startedAt: Date): boolean {
  return Date.now() - startedAt.getTime() > PAYMENT_CONFIRM_WAIT_MS;
}

/**
 * Куди веде «Перевірити статус»: власнику (увійшов) — у кабінет, браузеру з токеном — на сторінку
 * замовлення без форми, решті — на форму пошуку.
 */
async function statusHref(num: string | undefined, token: string | undefined, hasToken: boolean): Promise<string> {
  if (!num) return "/order-status/";
  const user = await getAccountUser().catch(() => null);
  if (user) {
    const own = await prisma.order.findFirst({ where: orderByNumberWhere(user, num), select: { id: true } }).catch(() => null);
    if (own) return `/account/orders/${encodeURIComponent(num)}`;
  }
  if (hasToken && token) return `/order-status/${encodeURIComponent(num)}?t=${token}`;
  return "/order-status/";
}

/** Коли востаннє відкривали оплату WayForPay для замовлення. */
async function lastPaymentStartedAt(orderId: string, fallback: Date): Promise<Date> {
  const log = await prisma.integrationLog.findFirst({
    where: { integration: "wayforpay", endpoint: "createPaymentSession", entityId: orderId },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  }).catch(() => null);
  return log?.createdAt ?? fallback;
}

export default async function CheckoutSuccessPage({
  searchParams,
}: {
  searchParams: Promise<{ order?: string; status?: string; pm?: string; t?: string }>;
}) {
  const { order: orderNumber, status, t } = await searchParams;
  const hint: ReturnHint = status === "failed" || status === "Declined" ? "failed" : status === "approved" ? "approved" : null;

  const order = orderNumber
    ? await prisma.order.findFirst({
        where: { OR: [{ orderNumber }, { publicOrderNumber: orderNumber }] },
        select: {
          id: true, orderNumber: true, publicOrderNumber: true, status: true, total: true, prepaymentAmount: true,
          paymentMethod: true, paymentStatus: true, paymentPurpose: true, deliveryStatus: true, createdAt: true,
        },
      }).catch(() => null)
    : null;

  const num = order ? order.publicOrderNumber || order.orderNumber : orderNumber;
  const hasToken = !!(order && num && verifyOrderToken(num, t));

  let state: CheckoutResultState = order ? checkoutResultState(order, hint) : hint === "failed" ? "unpaid" : "accepted";
  let waitedTooLong = false;
  if (order && state === "processing") {
    // Не чекаємо вічно: якщо підтвердження немає довше PAYMENT_CONFIRM_WAIT_MS — «не оплачено»
    if (overdueSince(await lastPaymentStartedAt(order.id, order.createdAt))) {
      state = "unpaid";
      waitedTooLong = true;
    }
  }

  // Шаблон способу оплати з адмінки — лише для станів, де оплата справді є або не потрібна
  let message = FALLBACK_MESSAGE;
  if (order && ["paid", "prepaid", "bank_transfer", "accepted"].includes(state)) {
    const pmRecord = await prisma.paymentMethod.findFirst({
      where: { key: order.paymentMethod },
      select: { customerInstruction: true, title: true },
    }).catch(() => null);
    const prepayment = order.prepaymentAmount || 0;
    const paid = state === "paid" ? order.total : state === "prepaid" ? prepayment : 0;
    message = renderTemplate(pmRecord?.customerInstruction || FALLBACK_MESSAGE, {
      orderNumber: num || "",
      totalAmount: formatAmount(order.total),
      paidAmount: formatAmount(paid),
      prepaymentAmount: formatAmount(prepayment),
      remainingAmount: formatAmount(order.total - paid),
      paymentMethodTitle: pmRecord?.title || "",
    });
  }

  const isCodOrder = !!order && (order.paymentPurpose === "cod_prepayment" || order.paymentMethod.includes("cod"));
  const canRepay = !!order && canPayOrder(order);
  const phone = state === "unpaid" || state === "refunded" ? await viberPhone() : DEFAULT_VIBER_PHONE;
  const checkStatusHref = await statusHref(num, t, hasToken);

  const view: Record<CheckoutResultState, { title: string; Icon: typeof CheckCircle; color: string }> = {
    paid: { title: "Замовлення оплачено!", Icon: CheckCircle, color: "text-green-600" },
    prepaid: { title: "Аванс отримано!", Icon: Package, color: "text-green-600" },
    bank_transfer: { title: "Замовлення прийнято!", Icon: CreditCard, color: "text-green-600" },
    accepted: { title: "Замовлення прийнято!", Icon: CheckCircle, color: "text-green-600" },
    refunded: { title: "Оплату повернено", Icon: RotateCcw, color: "text-gray-500" },
    unpaid: { title: isCodOrder ? "Аванс не оплачено" : "Замовлення не оплачено", Icon: XCircle, color: "text-red-500" },
    processing: { title: "Перевіряємо оплату", Icon: Clock, color: "text-amber-500" },
  };
  const { title, Icon, color } = view[state];

  return (
    <div className="max-w-xl mx-auto px-4 py-16 text-center">
      <div className="flex justify-center mb-6">
        <Icon className={`h-16 w-16 ${color}`} />
      </div>

      <h1 className="text-2xl font-bold text-gray-900">{title}</h1>

      {num && (
        <div className="mt-3">
          <p className="text-lg text-gray-600">Номер замовлення:</p>
          <div className="mt-1 flex items-center justify-center gap-2">
            <span className="text-xl font-bold font-mono text-gray-900">{num}</span>
            <OrderCopyButton orderNumber={num} />
          </div>
          <p className="mt-1 text-xs text-gray-400">Збережіть цей номер для перевірки статусу</p>
        </div>
      )}

      {state === "processing" && (
        <>
          <p className="mt-4 text-gray-500 leading-relaxed">
            Чекаємо підтвердження від платіжної системи. Це зазвичай займає кілька секунд — сторінка оновиться сама.
          </p>
          <PaymentStatusWatcher />
        </>
      )}

      {state === "unpaid" && (
        <div className="mt-4 space-y-4">
          <p className="text-gray-600 leading-relaxed">
            {waitedTooLong
              ? "Ми не отримали підтвердження оплати, тож замовлення поки не оплачено."
              : `Ваш платіж не пройшов, ${isCodOrder ? "аванс за замовлення не оплачено" : "замовлення не оплачено"}.`}{" "}
            Замовлення збережено.
          </p>
          {canRepay && hasToken && num && (
            <div className="max-w-xs mx-auto">
              <PayOrderButton orderNumber={num} token={t} size="lg" label="Оплатити" />
              <p className="mt-1 text-xs text-gray-400">Можна оплатити карткою ще раз</p>
            </div>
          )}
          {canRepay && !hasToken && (
            <p className="text-sm text-gray-500">
              Оплатити ще раз можна в <Link href={`/account/orders/${encodeURIComponent(num || "")}`} className="text-green-700 underline">особистому кабінеті</Link>.
            </p>
          )}
          <p className="text-sm text-gray-600">
            Якщо бажаєте отримати реквізити або зв&apos;язатися з менеджером — напишіть нам у Viber:{" "}
            <a href={buildViberUrl(phone)} className="inline-flex items-center gap-1 font-medium text-purple-700 hover:underline">
              <MessageCircle className="h-4 w-4" />{formatPhoneDisplay(phone)}
            </a>
          </p>
        </div>
      )}

      {state === "refunded" && (
        <p className="mt-4 text-gray-500 leading-relaxed">
          Кошти за це замовлення повернено. Якщо це помилка, напишіть нам у Viber:{" "}
          <a href={buildViberUrl(phone)} className="font-medium text-purple-700 hover:underline">{formatPhoneDisplay(phone)}</a>
        </p>
      )}

      {["paid", "prepaid", "bank_transfer", "accepted"].includes(state) && (
        <p className="mt-4 text-gray-500 leading-relaxed">{message}</p>
      )}

      {state === "prepaid" && (
        <div className="mt-4 bg-orange-50 border border-orange-200 rounded-lg p-4 text-sm text-orange-700">
          <Clock className="h-5 w-5 inline mr-1" />Решту суми ви сплатите при отриманні на пошті
        </div>
      )}

      {state === "bank_transfer" && (
        <div className="mt-4 bg-blue-50 border border-blue-200 rounded-lg p-4 text-sm text-blue-700">
          <CreditCard className="h-5 w-5 inline mr-1" />Менеджер надішле реквізити
        </div>
      )}

      <div className="mt-8 flex flex-col sm:flex-row gap-3 justify-center">
        <Link href={checkStatusHref} className="px-6 py-3 bg-green-600 text-white font-medium rounded-lg hover:bg-green-700 transition-colors">
          Перевірити статус
        </Link>
        <Link href="/" className="px-6 py-3 border border-gray-300 text-gray-700 font-medium rounded-lg hover:bg-gray-50 transition-colors">
          На головну
        </Link>
      </div>
    </div>
  );
}
