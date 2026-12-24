import type { Metadata } from "next";
import { headers } from "next/headers";
import { BANK_REQUISITES, detectPhonePlatform } from "@/shared/bank-requisites";
import { buildAbsoluteUrl } from "@/shared/url";
import { PaymentDetails } from "./PaymentDetails";

// Коротке посилання для Viber: реквізити для оплати на рахунок. Не для пошуку.
export const metadata: Metadata = {
  title: "Оплата замовлення",
  description: `Отримувач: ${BANK_REQUISITES.recipient}. Оберіть свій банк, реквізити заповняться автоматично.`,
  robots: { index: false, follow: false },
};

export default async function PaymentPage() {
  const userAgent = (await headers()).get("user-agent") ?? "";

  return (
    <div className="max-w-xl mx-auto px-4 py-6">
      <h1 className="text-2xl font-bold text-gray-900 mb-6">
        Оплата на рахунок {BANK_REQUISITES.recipient}
      </h1>
      <PaymentDetails
        platform={detectPhonePlatform(userAgent)}
        fallbackUrl={buildAbsoluteUrl("/oplata#rekvizyty")}
      />
    </div>
  );
}
