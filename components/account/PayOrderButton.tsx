"use client";

import { useState } from "react";
import { CreditCard } from "lucide-react";
import { Button } from "@/components/ui/Button";

/**
 * «Оплатити» для неоплаченого замовлення: та сама форма WayForPay, що й при оформленні.
 * Без token — з кабінету (потрібен вхід); з token — зі сторінки результату оформлення.
 */
export function PayOrderButton({ orderNumber, token, size = "sm", label = "Оплатити" }: {
  orderNumber: string; token?: string; size?: "sm" | "md" | "lg"; label?: string;
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handlePay = async () => {
    setLoading(true);
    setError("");
    try {
      const res = token
        ? await fetch(`/api/orders/${encodeURIComponent(orderNumber)}/pay`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ t: token }),
          })
        : await fetch(`/api/account/orders/${encodeURIComponent(orderNumber)}/pay`, { method: "POST" });
      const data = await res.json();
      if (!data.success) {
        setError(data.error?.message || "Не вдалося перейти до оплати");
        return;
      }
      if (data.data.testMode) {
        alert(`ТЕСТОВИЙ РЕЖИМ\n\nОплату замовлення ${data.data.orderNumber} зараховано автоматично (WayForPay не викликався).`);
        window.location.reload();
        return;
      }
      const paymentData = encodeURIComponent(JSON.stringify({ url: data.data.payment.url, fields: data.data.payment.formFields }));
      window.location.href = `/checkout/pay?data=${paymentData}`;
    } catch {
      setError("Помилка з'єднання");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className={`flex flex-col gap-1 ${size === "lg" ? "items-stretch" : "items-end"}`}>
      <Button size={size} loading={loading} onClick={handlePay} className="gap-1">
        <CreditCard className="h-4 w-4" /> {label}
      </Button>
      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  );
}
