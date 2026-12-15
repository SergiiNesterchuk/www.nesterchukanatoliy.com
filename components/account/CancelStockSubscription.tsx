"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function CancelStockSubscription({ id }: { id: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const cancel = async () => {
    setBusy(true);
    try {
      await fetch("/api/stock-subscriptions", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      router.refresh();
    } finally {
      setBusy(false);
    }
  };
  return (
    <button type="button" onClick={cancel} disabled={busy} className="text-xs text-gray-400 hover:text-red-600 flex-shrink-0">
      Скасувати
    </button>
  );
}
