"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function ResolveCrmProblemsButton({ count }: { count: number }) {
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  const handleResolve = async () => {
    if (!confirm(`Позначити всі ${count} проблем синхронізації як вирішені?`)) return;
    setLoading(true);
    try {
      await fetch("/api/admin/orders/resolve-sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ all: true }),
      });
      router.refresh();
    } finally {
      setLoading(false);
    }
  };

  return (
    <button
      onClick={handleResolve}
      disabled={loading}
      className="px-4 py-2 bg-white border rounded-lg text-sm hover:bg-gray-50 text-gray-700 disabled:opacity-50"
    >
      {loading ? "Обробка..." : `Позначити всі вирішеними (${count})`}
    </button>
  );
}
