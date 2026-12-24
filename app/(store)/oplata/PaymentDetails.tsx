import { CONTACT } from "@/shared/constants";
import {
  BANK_APPS,
  BANK_REQUISITES,
  buildBankUrl,
  type BankApp,
  type PhonePlatform,
} from "@/shared/bank-requisites";
import { buildViberUrl } from "@/shared/viber";
import { CopyField } from "./CopyField";

const { recipient, iban, taxId, purpose } = BANK_REQUISITES;

const BIG_BUTTON = "flex items-center justify-center min-h-16 px-4 rounded-xl text-xl font-bold";

export function PaymentDetails({ platform, fallbackUrl }: { platform: PhonePlatform | null; fallbackUrl: string }) {
  const bankLinks = platform
    ? BANK_APPS.flatMap((bank) => {
        const href = buildBankUrl(bank, platform, fallbackUrl);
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

      {platform ? (
        <section>
          <h2 className="text-2xl font-bold mb-1">1. Натисніть на свій банк</h2>
          <p className="mb-4">Реквізити і призначення «{purpose}» заповняться самі. Вам треба ввести лише суму.</p>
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
          <h2 className="text-2xl font-bold mb-1">1. Скануйте код у застосунку банку</h2>
          <p className="mb-4">Реквізити і призначення «{purpose}» заповняться самі. Вам треба ввести лише суму.</p>
          {/* eslint-disable-next-line @next/next/no-img-element -- QR-код віддаємо без перестискання */}
          <img src="/oplata-qr.png" alt="QR-код з реквізитами для оплати" width={260} height={260} className="border border-gray-300 rounded-xl" />
        </section>
      )}

      <section className="bg-green-50 rounded-xl p-4">
        <h2 className="text-2xl font-bold mb-1">2. Надішліть квитанцію</h2>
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
          <CopyField label="Призначення" value={purpose} />
        </div>
      </section>
    </div>
  );
}
