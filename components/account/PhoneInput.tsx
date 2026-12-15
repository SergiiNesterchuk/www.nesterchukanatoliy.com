"use client";

import { extractPhoneDigitsUA, formatPhoneDigitsUA } from "@/shared/phone";

/** Телефон у форматі +380 XX XXX XX XX; value — 9 цифр після +380. */
export function PhoneInput({
  id, label, value, onChange, error,
}: { id: string; label: string; value: string; onChange: (digits: string) => void; error?: string }) {
  return (
    <div className="w-full">
      <label htmlFor={id} className="block text-sm font-medium text-gray-700 mb-1">{label}</label>
      <div className={`flex items-center rounded-lg border text-sm transition-colors focus-within:ring-2 ${error ? "border-red-300 focus-within:border-red-500 focus-within:ring-red-200" : "border-gray-300 focus-within:border-green-500 focus-within:ring-green-200"}`}>
        <span className="pl-3 pr-1 text-gray-700 select-none">+380</span>
        <input
          id={id}
          type="tel"
          inputMode="numeric"
          autoComplete="tel"
          value={formatPhoneDigitsUA(value)}
          onChange={(e) => onChange(extractPhoneDigitsUA(e.target.value).slice(0, 9))}
          placeholder="XX XXX XX XX"
          className="w-full rounded-r-lg bg-transparent py-2 pr-3 focus:outline-none"
        />
      </div>
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
    </div>
  );
}

/** +380XXXXXXXXX → 9 цифр для PhoneInput. */
export function phoneToDigits(phone: string | null | undefined): string {
  return phone ? extractPhoneDigitsUA(phone).slice(0, 9) : "";
}
