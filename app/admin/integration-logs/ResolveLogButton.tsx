"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle } from "lucide-react";

export function ResolveLogButton({ id }: { id: string }) {
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  const handleResolve = async () => {
    setLoading(true);
    try {
      await fetch("/api/admin/integration-logs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "resolve", id }),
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
      title="Позначити вирішеним"
      className="inline-flex items-center gap-1 text-xs text-gray-500 hover:text-green-700 disabled:opacity-50 whitespace-nowrap"
    >
      <CheckCircle className="h-3.5 w-3.5" /> {loading ? "..." : "Вирішено"}
    </button>
  );
}
