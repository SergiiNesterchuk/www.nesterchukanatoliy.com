"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { PhoneInput, phoneToDigits } from "./PhoneInput";

interface Props {
  email: string;
  initial: { firstName: string; lastName: string; phone: string };
}

export function ProfileForm({ email, initial }: Props) {
  const [firstName, setFirstName] = useState(initial.firstName);
  const [lastName, setLastName] = useState(initial.lastName);
  const [phone, setPhone] = useState(phoneToDigits(initial.phone));
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    if (phone.length > 0 && phone.length !== 9) {
      setMessage({ ok: false, text: "Номер має містити 9 цифр після +380" });
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/account/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ firstName, lastName, phone: phone ? `+380${phone}` : "" }),
      });
      const data = await res.json();
      setMessage(data.success ? { ok: true, text: "Збережено" } : { ok: false, text: data.error?.message || "Не вдалося зберегти" });
    } catch {
      setMessage({ ok: false, text: "Помилка з'єднання" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="bg-white rounded-xl border p-6 space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Input id="firstName" label="Ім'я *" value={firstName} onChange={(e) => setFirstName(e.target.value)} required maxLength={50} autoComplete="given-name" />
        <Input id="lastName" label="Прізвище *" value={lastName} onChange={(e) => setLastName(e.target.value)} required maxLength={50} autoComplete="family-name" />
      </div>
      <PhoneInput id="phone" label="Телефон" value={phone} onChange={setPhone} />
      <div>
        <div className="block text-sm font-medium text-gray-700 mb-1">Email</div>
        <div className="text-sm text-gray-500">{email} <span className="text-xs text-gray-400">(з облікового запису для входу)</span></div>
      </div>
      <p className="text-xs text-gray-400">Ці дані автоматично підставляються під час оформлення замовлення.</p>
      <div className="flex items-center gap-3">
        <Button type="submit" loading={saving}>Зберегти</Button>
        {message && <span className={`text-sm ${message.ok ? "text-green-600" : "text-red-600"}`}>{message.text}</span>}
      </div>
    </form>
  );
}
