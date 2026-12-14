"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle } from "lucide-react";
import { Input } from "@/components/ui/Input";
import { adminFetch } from "@/shared/admin-fetch";
import { formatPrice } from "@/shared/money";
import { ORDER_STATUSES, PAYMENT_STATUSES, CRM_SYNC_STATUSES } from "@/shared/constants";

interface OrderRow {
  keycrmStatusName?: string | null;
  id: string;
  orderNumber: string;
  status: string;
  customerName: string;
  customerPhone: string;
  total: number;
  paymentStatus: string;
  keycrmSyncStatus: string;
  crmSyncIssue: string | null;
  keycrmSyncResolvedAt: string | null;
  createdAt: string;
}

export default function AdminOrdersPage() {
  const router = useRouter();
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [onlyProblems, setOnlyProblems] = useState(false);
  const [crmProblems, setCrmProblems] = useState(0);
  const [loadError, setLoadError] = useState("");
  const [resolving, setResolving] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);

  const load = (q = "", problems = onlyProblems) => {
    setLoading(true);
    setLoadError("");
    const params = new URLSearchParams();
    if (q) params.set("search", q);
    if (problems) params.set("crm", "problems");
    const qs = params.toString();
    adminFetch(`/api/admin/orders${qs ? `?${qs}` : ""}`)
      .then((r) => r.json())
      .then((d) => {
        if (d.success) {
          setOrders(d.data);
          setCrmProblems(d.meta?.counts?.crmProblems ?? 0);
          setIsAdmin(d.meta?.isAdmin === true);
        } else setLoadError(d.error?.message || "Помилка завантаження");
      })
      .catch(() => setLoadError("Не вдалося завантажити замовлення."))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    // ?crm=problems — посилання з дашборду
    const problems = new URLSearchParams(window.location.search).get("crm") === "problems";
    setOnlyProblems(problems);
    load("", problems);
  }, []);

  const handleSearch = () => load(search);

  // Позначити вирішеними: одне замовлення (id) або всі проблемні ("all")
  const [digestState, setDigestState] = useState<"idle" | "sending" | string>("idle");
  const sendPaidDigest = async () => {
    if (!window.confirm("Надіслати в Telegram-групу всі замовлення, оплачені за сьогодні?")) return;
    setDigestState("sending");
    try {
      const res = await adminFetch("/api/admin/notifications/paid-today", { method: "POST" });
      const d = await res.json();
      setDigestState(d.success ? `Надіслано в групу: ${d.data.sent} з ${d.data.count}` : (d.error?.message || "Помилка"));
    } catch {
      setDigestState("Немає з'єднання з сервером");
    }
  };

  const resolveSync = async (target: string) => {
    if (target === "all" && !confirm(`Позначити всі ${crmProblems} проблем синхронізації як вирішені?`)) return;
    setResolving(target);
    try {
      const res = await adminFetch("/api/admin/orders/resolve-sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(target === "all" ? { all: true } : { ids: [target] }),
      });
      const d = await res.json();
      if (!d.success) setLoadError(d.error?.message || "Не вдалося позначити вирішеним");
      else load(search);
    } catch {
      setLoadError("Не вдалося позначити вирішеним");
    } finally {
      setResolving(null);
    }
  };

  const toggleProblems = (value: boolean) => {
    setOnlyProblems(value);
    router.replace(value ? "/admin/orders?crm=problems" : "/admin/orders");
    load(search, value);
  };

  const badge = (value: string, map: Record<string, string>, color: string) => (
    <span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium ${color}`}>
      {map[value] || value}
    </span>
  );

  return (
    <div>
      <h1 className="text-2xl font-bold text-gray-900 mb-2">Замовлення</h1>
      <p className="text-sm text-gray-500 mb-4">Технічний контроль. Повне управління — у KeyCRM.</p>

      {crmProblems > 0 && !onlyProblems && (
        <button onClick={() => toggleProblems(true)} className="w-full mb-4 flex items-center gap-2 bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-700 hover:bg-red-100 text-left">
          <AlertTriangle className="h-4 w-4 flex-shrink-0" />
          <span><b>{crmProblems}</b> замовлень з проблемами синхронізації KeyCRM — показати</span>
        </button>
      )}

      <div className="flex flex-wrap gap-2 mb-4">
        <button onClick={() => toggleProblems(false)} className={`px-3 py-1.5 rounded-full text-sm border ${!onlyProblems ? "bg-green-600 text-white border-green-600" : "bg-white text-gray-600 border-gray-300"}`}>
          Усі
        </button>
        <button onClick={() => toggleProblems(true)} className={`px-3 py-1.5 rounded-full text-sm border ${onlyProblems ? "bg-red-600 text-white border-red-600" : "bg-white text-gray-600 border-gray-300"}`}>
          Проблеми з CRM{crmProblems > 0 ? ` (${crmProblems})` : ""}
        </button>
        {isAdmin && (
          <button onClick={sendPaidDigest} disabled={digestState === "sending"}
            className="px-3 py-1.5 rounded-full text-sm border border-gray-300 bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-50">
            {digestState === "sending" ? "Надсилаємо…" : "📨 Оплачені за сьогодні → Telegram"}
          </button>
        )}
        {digestState !== "idle" && digestState !== "sending" && <span className="text-sm text-gray-600">{digestState}</span>}
        {isAdmin && onlyProblems && crmProblems > 0 && (
          <button onClick={() => resolveSync("all")} disabled={resolving !== null}
            className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm border border-gray-300 bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-50">
            <CheckCircle className="h-4 w-4 text-green-600" />
            {resolving === "all" ? "Обробка..." : "Позначити всі вирішеними"}
          </button>
        )}
      </div>

      <div className="flex gap-2 mb-4">
        <Input
          id="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Пошук по номеру, імені, телефону, email..."
          onKeyDown={(e) => e.key === "Enter" && handleSearch()}
        />
        <button onClick={handleSearch} className="px-4 py-2 bg-gray-100 rounded-lg text-sm hover:bg-gray-200">Шукати</button>
      </div>

      {loading ? (
        <div className="p-8 text-center text-gray-500">Завантаження...</div>
      ) : (
        <div className="bg-white rounded-xl border overflow-hidden overflow-x-auto">
          <table className="w-full text-sm min-w-[800px]">
            <thead className="bg-gray-50 border-b">
              <tr>
                <th className="text-left px-4 py-3 font-medium text-gray-500">#</th>
                <th className="text-left px-4 py-3 font-medium text-gray-500">Клієнт</th>
                <th className="text-right px-4 py-3 font-medium text-gray-500">Сума</th>
                <th className="text-center px-4 py-3 font-medium text-gray-500">Статус</th>
                <th className="text-center px-4 py-3 font-medium text-gray-500">Оплата</th>
                <th className="text-center px-4 py-3 font-medium text-gray-500">CRM</th>
                <th className="text-left px-4 py-3 font-medium text-gray-500">Дата</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {orders.map((order) => (
                <tr
                  key={order.id}
                  onClick={() => router.push(`/admin/orders/${order.id}`)}
                  className="hover:bg-gray-50 cursor-pointer"
                >
                  <td className="px-4 py-3 font-mono text-xs">{order.orderNumber}</td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-gray-900">{order.customerName}</div>
                    <div className="text-gray-500 text-xs">{order.customerPhone}</div>
                  </td>
                  <td className="px-4 py-3 text-right font-medium">{formatPrice(order.total)}</td>
                  <td className="px-4 py-3 text-center">
                    {badge(order.status, ORDER_STATUSES, "bg-gray-100 text-gray-800")}
                    {order.keycrmStatusName && <div className="text-xs text-gray-400 mt-0.5">KeyCRM: {order.keycrmStatusName}</div>}
                  </td>
                  <td className="px-4 py-3 text-center">
                    {badge(order.paymentStatus, PAYMENT_STATUSES,
                      order.paymentStatus === "paid" ? "bg-green-100 text-green-800" :
                      order.paymentStatus === "failed" ? "bg-red-100 text-red-800" : "bg-yellow-100 text-yellow-800"
                    )}
                  </td>
                  <td className="px-4 py-3 text-center max-w-[260px]">
                    {badge(order.keycrmSyncStatus, CRM_SYNC_STATUSES,
                      order.keycrmSyncResolvedAt ? "bg-gray-100 text-gray-600" :
                      order.crmSyncIssue && order.keycrmSyncStatus === "synced" ? "bg-orange-100 text-orange-800" :
                      order.keycrmSyncStatus === "synced" ? "bg-green-100 text-green-800" :
                      order.keycrmSyncStatus === "failed" ? "bg-red-100 text-red-800" : "bg-yellow-100 text-yellow-800"
                    )}
                    {order.crmSyncIssue && (
                      <>
                        <div className="text-xs text-red-600 mt-1 text-left line-clamp-2" title={order.crmSyncIssue}>{order.crmSyncIssue}</div>
                        {isAdmin && (
                          <button onClick={(e) => { e.stopPropagation(); resolveSync(order.id); }} disabled={resolving !== null}
                            className="mt-1 inline-flex items-center gap-1 text-xs text-gray-500 hover:text-green-700 disabled:opacity-50">
                            <CheckCircle className="h-3.5 w-3.5" /> {resolving === order.id ? "..." : "Вирішено"}
                          </button>
                        )}
                      </>
                    )}
                    {order.keycrmSyncResolvedAt && (
                      <div className="text-xs text-gray-400 mt-1">Позначено вирішеним</div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-gray-500 text-xs">{new Date(order.createdAt).toLocaleDateString("uk-UA")}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {loadError && <div className="p-8 text-center text-red-500">{loadError}</div>}
          {!loadError && orders.length === 0 && (
            <div className="p-8 text-center text-gray-500">{onlyProblems ? "Проблемних замовлень немає" : "Замовлень немає"}</div>
          )}
        </div>
      )}
    </div>
  );
}
