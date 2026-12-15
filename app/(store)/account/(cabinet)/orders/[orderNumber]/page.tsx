import { redirect, notFound } from "next/navigation";
import { getAccountUser, orderByNumberWhere } from "@/shared/account";
import { canPayOrder } from "@/shared/account-rules";
import { formatPhoneUA } from "@/shared/phone";
import { statusColor } from "@/components/account/StatusBadge";
import { PayOrderButton } from "@/components/account/PayOrderButton";
import Link from "next/link";
import { prisma } from "@/shared/db";
import { formatPrice } from "@/shared/money";
import { Package, CreditCard, Truck, Clock, ArrowLeft } from "lucide-react";
import { RepeatOrderButton } from "./RepeatOrderButton";
import { CopyButton } from "@/components/ui/CopyButton";
import { DELIVERY_STATUS_LABELS, ORDER_STATUS_LABELS, PAYMENT_STATUS_LABELS, customerDeliveryStatus, customerOrderStatus, customerTrackingNumber, customerVisibleHistory, formatHistoryMessage } from "@/shared/order-statuses";

export const dynamic = "force-dynamic";

const ORDER_LABELS = ORDER_STATUS_LABELS;
const PAYMENT_LABELS = PAYMENT_STATUS_LABELS;
const DELIVERY_LABELS = DELIVERY_STATUS_LABELS;
export default async function AccountOrderDetailPage({
  params,
}: {
  params: Promise<{ orderNumber: string }>;
}) {
  const user = await getAccountUser();
  if (!user) redirect("/account/login");

  const { orderNumber } = await params;
  const decodedNumber = decodeURIComponent(orderNumber);

  const order = await prisma.order.findFirst({
    where: orderByNumberWhere(user, decodedNumber),
    include: {
      items: { include: { product: { select: { slug: true, isActive: true } } } },
      statusHistory: { orderBy: { createdAt: "desc" }, take: 20 },
    },
  });

  if (!order) notFound();

  const num = order.publicOrderNumber || order.orderNumber;
  const prepayUAH = order.prepaymentAmount ? order.prepaymentAmount / 100 : 0;
  const remainingUAH = order.prepaymentAmount ? (order.total - order.prepaymentAmount) / 100 : 0;
  // Правило «без оплати — Очікує оплати»: клієнт не бачить статусів відправки до оплати
  const orderStatus = customerOrderStatus(order);
  const deliveryStatus = customerDeliveryStatus(order);
  const history = customerVisibleHistory(order.statusHistory, order);
  const trackingNumber = customerTrackingNumber(order);

  return (
    <div className="max-w-2xl">
      <Link href="/account/orders" className="text-sm text-gray-500 hover:text-gray-700 flex items-center gap-1 mb-4">
        <ArrowLeft className="h-4 w-4" /> Мої замовлення
      </Link>

      {/* Header */}
      <div className="bg-white rounded-xl border p-6 mb-6">
        <div className="flex items-center justify-between mb-4">
          <h1 className="text-xl font-bold">Замовлення №{num}</h1>
          <span className="text-sm text-gray-400">{order.createdAt.toLocaleDateString("uk-UA")}</span>
        </div>

        {/* 3 status blocks */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {/* Order status */}
          <div className="flex items-center gap-2">
            <Package className="h-5 w-5 text-gray-400 flex-shrink-0" />
            <div>
              <div className="text-xs text-gray-500">Статус замовлення</div>
              <span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium ${statusColor(orderStatus)}`}>
                {ORDER_LABELS[orderStatus] || orderStatus}
              </span>
            </div>
          </div>

          {/* Payment status */}
          <div className="flex items-center gap-2">
            <CreditCard className="h-5 w-5 text-gray-400 flex-shrink-0" />
            <div>
              <div className="text-xs text-gray-500">Оплата</div>
              <span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium ${statusColor(order.paymentStatus)}`}>
                {PAYMENT_LABELS[order.paymentStatus] || order.paymentStatus}
              </span>
            </div>
          </div>

          {/* Delivery status */}
          <div className="flex items-center gap-2">
            <Truck className="h-5 w-5 text-gray-400 flex-shrink-0" />
            <div>
              <div className="text-xs text-gray-500">Доставка</div>
              <span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium ${statusColor(deliveryStatus)}`}>
                {DELIVERY_LABELS[deliveryStatus] || deliveryStatus}
              </span>
            </div>
          </div>
        </div>

        {/* Tracking number + Copy + Nova Poshta link */}
        {trackingNumber && (
          <div className="mt-4 bg-blue-50 rounded-lg p-3 text-sm text-blue-700 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <strong>ТТН:</strong>
              <span className="font-mono">{trackingNumber}</span>
              <CopyButton text={trackingNumber} />
            </div>
            <div className="flex items-center gap-2 flex-shrink-0">
              {/^\d{14}$/.test(trackingNumber) && (
                <a
                  href={`https://novaposhta.ua/tracking/?cargo_number=${trackingNumber}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-3 py-1 bg-blue-600 text-white rounded-lg text-xs font-medium hover:bg-blue-700 transition-colors"
                >
                  Відстежити
                </a>
              )}
            </div>
          </div>
        )}

        {/* Prepayment info */}
        {prepayUAH > 0 && (
          <div className="mt-4 bg-orange-50 rounded-lg p-3 text-sm text-orange-700">
            Аванс {prepayUAH} грн. Решта при отриманні: {remainingUAH} грн
          </div>
        )}

        {canPayOrder(order) && (
          <div className="mt-4 flex items-center justify-between gap-3 bg-yellow-50 rounded-lg p-3">
            <span className="text-sm text-yellow-800">Замовлення ще не оплачене</span>
            <PayOrderButton orderNumber={num} size="md" />
          </div>
        )}
      </div>

      {/* Delivery details */}
      <div className="bg-white rounded-xl border p-6 mb-6">
        <h2 className="font-semibold mb-3">Доставка</h2>
        <div className="text-sm space-y-1 text-gray-600">
          <div><span className="text-gray-500">Покупець:</span> {order.customerName}, {formatPhoneUA(order.customerPhone)}</div>
          {order.recipientName && (
            <div><span className="text-gray-500">Отримувач:</span> {order.recipientName}{order.recipientPhone ? `, ${formatPhoneUA(order.recipientPhone)}` : ""}</div>
          )}
          {order.deliveryCity && <div><span className="text-gray-500">Місто:</span> {order.deliveryCity}</div>}
          {order.deliveryBranchName && <div><span className="text-gray-500">Відділення:</span> {order.deliveryBranchName}</div>}
          {order.deliveryMethod === "nova_poshta_courier" && order.deliveryAddress && (
            <div><span className="text-gray-500">Адреса:</span> {order.deliveryAddress}</div>
          )}
          {trackingNumber && (
            <div className="flex items-center gap-1.5">
              <span className="text-gray-500">ТТН:</span>
              {/^\d{14}$/.test(trackingNumber)
                ? <a href={`https://novaposhta.ua/tracking/?cargo_number=${trackingNumber}`} target="_blank" rel="noopener noreferrer" className="font-mono text-blue-700 hover:underline">{trackingNumber}</a>
                : <span className="font-mono">{trackingNumber}</span>}
              <CopyButton text={trackingNumber} />
            </div>
          )}
        </div>
      </div>

      {/* Items */}
      <div className="bg-white rounded-xl border p-6 mb-6">
        <h2 className="font-semibold mb-3">Товари</h2>
        <div className="divide-y">
          {order.items.map((item) => {
            const productUrl = item.product?.isActive ? `/${item.product.slug}/` : null;
            return (
              <div key={item.id} className="flex items-center gap-3 py-2 text-sm">
                {item.imageUrl
                  ? <img src={item.imageUrl} alt="" className="h-12 w-12 rounded object-cover flex-shrink-0 bg-gray-50" />
                  : <div className="h-12 w-12 rounded bg-gray-50 flex-shrink-0" />}
                <div className="flex-1 min-w-0">
                  {productUrl
                    ? <Link href={productUrl} className="hover:text-green-700">{item.name}</Link>
                    : <span>{item.name}</span>}
                  <div className="text-xs text-gray-400">{formatPrice(item.price)} × {item.quantity}</div>
                </div>
                <span className="font-medium flex-shrink-0">{formatPrice(item.lineTotal)}</span>
              </div>
            );
          })}
        </div>
        <div className="border-t mt-2 pt-2 flex justify-between font-semibold">
          <span>Разом</span><span>{formatPrice(order.total)}</span>
        </div>
      </div>

      {/* History timeline */}
      {history.length > 0 && (
        <div className="bg-white rounded-xl border p-6 mb-6">
          <h2 className="font-semibold mb-3">Історія замовлення</h2>
          <div className="space-y-3">
            {history.map((h) => (
              <div key={h.id} className="flex items-start gap-3">
                <Clock className="h-4 w-4 text-gray-400 mt-0.5 flex-shrink-0" />
                <div>
                  <div className="text-sm font-medium">
                    {formatHistoryMessage({
                      source: h.source,
                      oldStatus: h.oldStatus,
                      newStatus: h.newStatus,
                      message: h.message,
                    })}
                  </div>
                  <div className="text-xs text-gray-400">{h.createdAt.toLocaleString("uk-UA")}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="flex gap-3 justify-center">
        <RepeatOrderButton items={order.items.map((i) => ({ productId: i.productId, name: i.name, quantity: i.quantity }))} />
        <Link href="/" className="text-sm text-gray-500 hover:underline px-4 py-2">На сайт</Link>
      </div>
    </div>
  );
}
