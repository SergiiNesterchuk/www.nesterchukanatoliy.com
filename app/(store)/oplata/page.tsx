import type { Metadata } from "next";
import { headers } from "next/headers";
import { detectPhonePlatform } from "@/shared/bank-requisites";
import { CONTACT } from "@/shared/constants";
import { buildAbsoluteUrl } from "@/shared/url";
import { PaymentDetails } from "./PaymentDetails";

// Коротке посилання для Viber: реквізити для оплати на рахунок. Не для пошуку.
export const metadata: Metadata = {
  title: "Оплата замовлення",
  description: `Отримувач: ${CONTACT.owner}. Оберіть свій банк, реквізити заповняться автоматично.`,
  robots: { index: false, follow: false },
};

export default async function PaymentPage() {
  const userAgent = (await headers()).get("user-agent") ?? "";

  return (
    <div className="max-w-xl mx-auto px-4 py-6">
      <h1 className="text-3xl font-bold text-gray-900 mb-4">Оплата замовлення</h1>
      <PaymentDetails
        platform={detectPhonePlatform(userAgent)}
        fallbackUrl={buildAbsoluteUrl("/oplata#rekvizyty")}
      />
    </div>
  );
}
