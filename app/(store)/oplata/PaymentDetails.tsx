"use client";

import { useState } from "react";
import { CONTACT } from "@/shared/constants";
import {
  BANK_APPS,
  BANK_REQUISITES,
  buildBankUrl,
  buildPurpose,
  cleanOrderRef,
  type BankApp,
  type PhonePlatform,
} from "@/shared/bank-requisites";
import { buildViberUrl } from "@/shared/viber";
import { CopyField } from "./CopyField";

const { recipient, iban, taxId } = BANK_REQUISITES;

const BIG_BUTTON = "flex items-center justify-center min-h-16 px-4 rounded-xl text-xl font-bold";

export function PaymentDetails({ platform, fallbackUrl }: { platform: PhonePlatform | null; fallbackUrl: string }) {
  const [orderRef, setOrderRef] = useState("");

  const bankLinks = platform
    ? BANK_APPS.flatMap((bank) => {
        const href = buildBankUrl(bank, platform, orderRef, fallbackUrl);
        return href ? [{ bank, href }] : [];
      })
    : [];

  const bankButton = ({ bank, href }: { bank: BankApp; href: string }) => (
    <a
      key={bank.id}
      href={href}
      style={{ backgroundColor: bank.bg, color: bank.fg }}
      className={`${BIG_BUTTON} shadow-sm hover:opacity-90 active:opacity-80`}
    >
      {bank.name}
    </a>
  );

  return (
    <div className="space-y-6 text-lg text-gray-900">
      <div className="bg-white rounded-xl border border-gray-300 p-4">
        <div className="text-base text-gray-600">Отримувач</div>
        <div className="font-semibold">{recipient}</div>
        <div className="text-base text-gray-600 mt-2">IBAN</div>
        <div className="font-semibold break-all">{iban}</div>
      </div>

      <section>
        <label htmlFor="orderRef" className="block text-2xl font-bold mb-1">
          1. Номер замовлення
        </label>
        <p className="mb-2">Якщо не знаєте, залиште порожнім.</p>
        <input
          id="orderRef"
          value={orderRef}
          onChange={(e) => setOrderRef(cleanOrderRef(e.target.value))}
          onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
          enterKeyHint="done"
          autoComplete="off"
          className="w-full min-h-14 px-4 rounded-xl border-2 border-gray-300 text-xl focus:outline-none focus:border-green-600"
        />
        <p className="mt-2">
          Обов&apos;язкове призначення платежу ми вже заповнили: <strong>«{buildPurpose(orderRef)}»</strong>.
        </p>
      </section>

      {platform ? (
        <section>
          <h2 className="text-2xl font-bold mb-1">2. Натисніть на свій банк</h2>
          <p className="mb-4">Реквізити заповняться самі. Вам треба ввести лише суму.</p>
          <div className="space-y-3">
            {bankLinks.filter(({ bank }) => bank.primary).map(bankButton)}
            <details>
              <summary className={`${BIG_BUTTON} border-2 border-gray-300 cursor-pointer`}>Інший банк</summary>
              <div className="space-y-3 mt-3">
                {bankLinks.filter(({ bank }) => !bank.primary).map(bankButton)}
                <p>Немає вашого банку, наприклад Ощадбанку? Скопіюйте реквізити нижче.</p>
              </div>
            </details>
          </div>
        </section>
      ) : (
        <section>
          <h2 className="text-2xl font-bold mb-1">2. Скануйте код у застосунку банку</h2>
          <p className="mb-4">Реквізити заповняться самі. Вам треба ввести лише суму.</p>
          {/* eslint-disable-next-line @next/next/no-img-element -- QR-код віддаємо без перестискання */}
          <img src="/oplata-qr.png" alt="QR-код з реквізитами для оплати" width={260} height={260} className="border border-gray-300 rounded-xl" />
          {orderRef && <p className="mt-2">Номера замовлення в коді немає, допишіть його в банку.</p>}
        </section>
      )}

      <section className="bg-green-50 rounded-xl p-4">
        <h2 className="text-2xl font-bold mb-1">3. Надішліть квитанцію</h2>
        <p className="mb-3">
          Після оплати надішліть, будь ласка, квитанцію або скріншот у Viber на номер{" "}
          <strong className="whitespace-nowrap">{CONTACT.phoneDisplay}</strong>.
        </p>
        <a href={buildViberUrl(CONTACT.phone)} className={`${BIG_BUTTON} bg-[#7360f2] text-white shadow-sm hover:opacity-90 active:opacity-80`}>
          Відкрити Viber
        </a>
      </section>

      <section id="rekvizyty" className="scroll-mt-24">
        <h2 className="text-2xl font-bold mb-1">{platform ? "Банк не відкрився?" : "Або скопіюйте реквізити"}</h2>
        <p className="mb-4">{platform ? "Скопіюйте реквізити і вставте їх у своєму банку." : "Вставте їх у своєму банку."}</p>
        <div className="bg-white rounded-xl border border-gray-300 divide-y divide-gray-300">
          <CopyField label="IBAN" value={iban} />
          <CopyField label="Отримувач" value={recipient} />
          <CopyField label="ІПН/ЄДРПОУ" value={taxId} />
          <CopyField label="Призначення" value={buildPurpose(orderRef)} />
        </div>
      </section>
    </div>
  );
}
