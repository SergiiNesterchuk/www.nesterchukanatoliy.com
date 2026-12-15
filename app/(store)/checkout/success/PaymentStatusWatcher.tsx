"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

/**
 * Оплату ще не підтверджено (колбек WayForPay може йти кілька секунд): оновлюємо сторінку,
 * доки статус не зміниться. Після очікування сервер сам покаже «не оплачено» (за createdAt сесії).
 */
export function PaymentStatusWatcher({ intervalMs = 3000 }: { intervalMs?: number }) {
  const router = useRouter();
  const [dots, setDots] = useState(0);
  useEffect(() => {
    const t = setInterval(() => { router.refresh(); setDots((d) => (d + 1) % 4); }, intervalMs);
    return () => clearInterval(t);
  }, [router, intervalMs]);
  return (
    <div className="mt-4 flex items-center justify-center gap-2 text-sm text-gray-500">
      <Loader2 className="h-4 w-4 animate-spin" /> Перевіряємо оплату{".".repeat(dots)}
    </div>
  );
}
