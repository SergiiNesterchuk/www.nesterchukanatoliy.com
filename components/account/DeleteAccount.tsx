"use client";

import { useState } from "react";
import { signOut } from "next-auth/react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";

export function DeleteAccount() {
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleDelete = async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/account/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: confirm.trim() }),
      });
      const data = await res.json();
      if (!data.success) {
        setError(data.error?.message || "Не вдалося видалити акаунт");
        return;
      }
      await signOut({ callbackUrl: "/?account_deleted=1" });
    } catch {
      setError("Помилка з'єднання");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="bg-white rounded-xl border p-6">
      <h2 className="font-semibold text-gray-900 mb-1">Видалення акаунта</h2>
      <p className="text-sm text-gray-500 mb-3">
        Буде видалено профіль, адреси, обране та підписки на наявність. Ваші замовлення лишаться в магазині
        (для гарантії й обліку), але більше не будуть прив&apos;язані до акаунта і не показуватимуться в кабінеті.
      </p>
      {!open ? (
        <button type="button" onClick={() => setOpen(true)} className="text-sm text-red-600 hover:underline">
          Видалити акаунт
        </button>
      ) : (
        <div className="space-y-3">
          <Input id="deleteConfirm" label="Щоб підтвердити, введіть ВИДАЛИТИ" value={confirm} onChange={(e) => setConfirm(e.target.value)} error={error} />
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={() => { setOpen(false); setConfirm(""); setError(""); }}>Скасувати</Button>
            <Button type="button" loading={loading} disabled={confirm.trim() !== "ВИДАЛИТИ"} onClick={handleDelete} className="bg-red-600 hover:bg-red-700 focus:ring-red-500">
              Видалити назавжди
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
