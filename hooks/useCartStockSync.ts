"use client";

import { useEffect, useState } from "react";
import { useCartStore } from "./useCart";

/**
 * Звірити кошик із сервером: наявність і залишки в localStorage можуть бути застарілими.
 * Повертає текст попереджень сервера (порожній, якщо все гаразд). Сервер усе одно перевіряє при оформленні.
 */
export function useCartStockSync(enabled = true): string {
  const [notice, setNotice] = useState("");
  const ids = useCartStore((s) => s.items.map((i) => i.productId).join(","));

  useEffect(() => {
    if (!enabled || !ids) return;
    const { items, syncStock } = useCartStore.getState();
    let cancelled = false;
    fetch("/api/cart/validate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: items.map((i) => ({ productId: i.productId, quantity: i.quantity })) }),
    })
      .then((r) => r.json())
      .then((d) => {
        if (cancelled || !d.success || !d.data) return;
        syncStock(d.data.items);
        setNotice((d.data.errors as string[]).join(" "));
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [enabled, ids]);

  return notice;
}
