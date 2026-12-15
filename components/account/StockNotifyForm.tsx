"use client";

import { useEffect, useState } from "react";
import { Bell } from "lucide-react";
import { Button } from "@/components/ui/Button";

/** «Повідомити, коли з'явиться» для товару, якого немає в наявності. */
export function StockNotifyForm({ productId }: { productId: string }) {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  // Покупцю, що увійшов, підставляємо email акаунта
  useEffect(() => {
    fetch("/api/auth/session")
      .then((r) => r.json())
      .then((s) => { if (s?.user?.email) setEmail((v) => v || s.user.email); })
      .catch(() => {});
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setResult(null);
    try {
      const res = await fetch("/api/stock-subscriptions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId, email }),
      });
      const data = await res.json();
      setResult(data.success ? { ok: true, text: data.data.message } : { ok: false, text: data.error?.message || "Не вдалося підписатися" });
    } catch {
      setResult({ ok: false, text: "Помилка з'єднання" });
    } finally {
      setLoading(false);
    }
  };

  if (result?.ok) {
    return <div className="bg-green-50 border border-green-200 rounded-lg p-3 text-sm text-green-700">{result.text}</div>;
  }

  return (
    <form onSubmit={handleSubmit} className="bg-gray-50 rounded-lg p-3 space-y-2">
      <div className="flex items-center gap-2 text-sm font-medium text-gray-800">
        <Bell className="h-4 w-4" /> Повідомити, коли з&apos;явиться
      </div>
      <div className="flex gap-2">
        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="your@email.com"
          aria-label="Email для повідомлення"
          className="flex-1 min-w-0 rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-200 focus:border-green-500"
        />
        <Button type="submit" size="sm" loading={loading}>Повідомити</Button>
      </div>
      {result && !result.ok && <p className="text-xs text-red-600">{result.text}</p>}
    </form>
  );
}
