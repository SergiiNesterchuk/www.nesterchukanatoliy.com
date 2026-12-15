import { redirect } from "next/navigation";
import Link from "next/link";
import { prisma } from "@/shared/db";
import { formatPrice } from "@/shared/money";
import { getAccountUser, ordersWhereForUser } from "@/shared/account";
import { canPayOrder, isOrderFinished } from "@/shared/account-rules";
import { DELIVERY_STATUS_LABELS, ORDER_STATUS_LABELS, PAYMENT_STATUS_LABELS, customerDeliveryStatus, customerOrderStatus, customerTrackingNumber } from "@/shared/order-statuses";
import { StatusBadge } from "@/components/account/StatusBadge";
import { PayOrderButton } from "@/components/account/PayOrderButton";
import { ShoppingBag, Truck } from "lucide-react";
import { cn } from "@/shared/cn";

export const dynamic = "force-dynamic";

export default async function AccountOrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const user = await getAccountUser();
  if (!user) redirect("/account/login");
  const { tab } = await searchParams;
  const showFinished = tab === "done";

  const orders = await prisma.order.findMany({
    where: ordersWhereForUser(user),
    include: { items: { select: { name: true } } },
    orderBy: { createdAt: "desc" },
    take: 100,
  });

  const active = orders.filter((o) => !isOrderFinished(o));
  const finished = orders.filter((o) => isOrderFinished(o));
  const visible = showFinished ? finished : active;

  return (
    <div>
      <h1 className="text-2xl font-bold text-gray-900 mb-4">Мої замовлення</h1>

      <div className="flex gap-2 mb-5">
        {[
          { key: "active", label: "Активні", count: active.length, href: "/account/orders" },
          { key: "done", label: "Завершені", count: finished.length, href: "/account/orders?tab=done" },
        ].map((t) => {
          const selected = (t.key === "done") === showFinished;
          return (
            <Link
              key={t.key}
              href={t.href}
              className={cn(
                "px-4 py-1.5 rounded-full text-sm border transition-colors",
                selected ? "bg-green-600 text-white border-green-600" : "bg-white text-gray-600 border-gray-300 hover:border-green-500"
              )}
            >
              {t.label} <span className={selected ? "text-green-100" : "text-gray-400"}>{t.count}</span>
            </Link>
          );
        })}
      </div>

      {visible.length === 0 ? (
        <div className="text-center py-16 bg-white rounded-xl border">
          <ShoppingBag className="mx-auto h-12 w-12 text-gray-300 mb-4" />
          <p className="text-gray-500 mb-4">
            {orders.length === 0 ? "У вас поки немає замовлень" : showFinished ? "Завершених замовлень поки немає" : "Активних замовлень немає"}
          </p>
          <Link href="/katalog/" className="text-green-600 hover:underline">Перейти до каталогу</Link>
        </div>
      ) : (
        <div className="space-y-3">
          {visible.map((order) => {
            const num = order.publicOrderNumber || order.orderNumber;
            const orderStatus = customerOrderStatus(order);
            const deliveryStatus = customerDeliveryStatus(order);
            const ttn = customerTrackingNumber(order);
            return (
              <div key={order.id} className="bg-white rounded-xl border p-4 hover:shadow-md transition-shadow">
                <Link href={`/account/orders/${encodeURIComponent(num)}`} className="block">
                  <div className="flex items-center justify-between mb-2">
                    <span className="font-semibold text-gray-900">№{num}</span>
                    <span className="text-sm text-gray-400">{order.createdAt.toLocaleDateString("uk-UA")}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 mb-2">
                    <StatusBadge value={orderStatus} labels={ORDER_STATUS_LABELS} />
                    <StatusBadge value={order.paymentStatus} labels={PAYMENT_STATUS_LABELS} />
                    {deliveryStatus !== "none" && <StatusBadge value={deliveryStatus} labels={DELIVERY_STATUS_LABELS} />}
                  </div>
                  {ttn && (
                    <div className="flex items-center gap-1.5 text-xs text-blue-700 mb-2">
                      <Truck className="h-3.5 w-3.5" /> ТТН <span className="font-mono">{ttn}</span>
                    </div>
                  )}
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-gray-500 truncate">{order.items.map((i) => i.name).join(", ")}</span>
                    <span className="font-medium flex-shrink-0 ml-2">{formatPrice(order.total)}</span>
                  </div>
                </Link>
                {canPayOrder(order) && (
                  <div className="mt-3 pt-3 border-t flex justify-end">
                    <PayOrderButton orderNumber={num} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
