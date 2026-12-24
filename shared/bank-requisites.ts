import { CONTACT } from "@/shared/constants";

/**
 * Реквізити для оплати на рахунок і посилання, що відкривають їх у застосунку банку.
 * Модуль без залежностей від сервера — працює і в браузері (сторінка /oplata).
 *
 * Формат посилання — структура QR-коду НБУ, версія 002 (постанова НБУ № 97):
 * рядки через LF, закодовані Base64URL без "=".
 */
export const BANK_REQUISITES = {
  recipient: CONTACT.owner,
  iban: "UA703220010000026003370067504",
  taxId: CONTACT.ipn,
  purpose: "Оплата за товар",
} as const;

const NBU_QR_HOST_PATH = "bank.gov.ua/qr/";
export const ORDER_REF_MAX_LENGTH = 20;

/**
 * Номер замовлення, який покупець вводить сам: лише літери, цифри й дефіс.
 * Усе інше (пробіли, переноси рядків, "№") відкидається — так введене значення
 * не може додати чи змінити інші поля платежу.
 */
export function cleanOrderRef(raw: string): string {
  return raw.replace(/[^0-9A-Za-zА-Яа-яІіЇїЄєҐґ-]/g, "").slice(0, ORDER_REF_MAX_LENGTH);
}

export function buildPurpose(orderRef = ""): string {
  const ref = cleanOrderRef(orderRef);
  return ref ? `${BANK_REQUISITES.purpose}, замовлення ${ref}` : BANK_REQUISITES.purpose;
}

function toBase64Url(text: string): string {
  const binary = Array.from(new TextEncoder().encode(text), (b) => String.fromCharCode(b)).join("");
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Закодовані реквізити без суми: суму покупець вводить у банку сам. */
export function buildNbuPayload(orderRef = ""): string {
  return toBase64Url([
    "BCD", "002", "1", "UCT", "",
    BANK_REQUISITES.recipient,
    BANK_REQUISITES.iban,
    "", // сума
    BANK_REQUISITES.taxId,
    "", "",
    buildPurpose(orderRef),
    "",
  ].join("\n"));
}

/** Універсальне посилання НБУ: який банк відкрити, вирішує телефон. */
export function buildNbuUrl(orderRef = ""): string {
  return `https://${NBU_QR_HOST_PATH}${buildNbuPayload(orderRef)}`;
}

export type PhonePlatform = "ios" | "android";

export interface BankApp {
  id: string;
  name: string;
  /** Головні банки — великі кнопки, решта — у списку «Інший банк». */
  primary?: boolean;
  /** Кольори кнопки в стилі банку: фон і текст (контраст тексту не нижче 4:1). */
  bg: string;
  fg: string;
  /** Адреса застосунку на iPhone, до якої дописуються реквізити. */
  iosPrefix?: string;
  /** Пакет застосунку в Google Play. */
  androidPackage?: string;
}

/**
 * Адреси для iPhone — з відкритої бібліотеки skules777/nbu-qr-code-kotlin (NBUQRBank.kt):
 * Приват24 і monobank, за словами автора, перевірені оплатою на iPhone, решта — ні.
 * Банк показуємо лише на тій платформі, де його підтримку підтверджують два
 * незалежні сервіси (довідки ibanoplata.com і myiban.com.ua). Тому, наприклад,
 * ПУМБ, Sense і Укргазбанк є тільки на Android, а Ощадбанку немає зовсім —
 * він таких посилань не приймає.
 */
export const BANK_APPS: readonly BankApp[] = [
  { id: "privat24", name: "Приват24", primary: true, bg: "#013f58", fg: "#ffffff", iosPrefix: "https://www.privat24.ua/rd/send_qr/nbu/", androidPackage: "ua.privatbank.ap24" },
  { id: "monobank", name: "monobank", primary: true, bg: "#000000", fg: "#ffffff", iosPrefix: "https://mbnk.app/qr/", androidPackage: "com.ftband.mono" },
  { id: "raiffeisen", name: "Райффайзен Банк", bg: "#ffe700", fg: "#000000", iosPrefix: "https://my-raif.apps.raiffeisen.ua/qr?payload=", androidPackage: "ua.raiffeisen.myraif" },
  { id: "abank", name: "А-Банк", bg: "#00d352", fg: "#000000", iosPrefix: "abank24://bank.gov.ua/qr/", androidPackage: "ua.com.abank" },
  { id: "otp", name: "ОТП Банк", bg: "#37821b", fg: "#ffffff", iosPrefix: "otpbankua://payment/qr/", androidPackage: "ua.otpbank.android" },
  { id: "pumb", name: "ПУМБ", bg: "#fa0019", fg: "#ffffff", androidPackage: "com.fuib.android.spot.online" },
  { id: "sense", name: "Sense Bank", bg: "#2722ff", fg: "#ffffff", androidPackage: "ua.alfabank.mobile.android" },
  { id: "ukrgasbank", name: "Укргазбанк", bg: "#0055b8", fg: "#ffffff", androidPackage: "com.ugb.app" },
];

/** null — планшет чи комп'ютер: там замість кнопок банків показуємо QR-код. */
export function detectPhonePlatform(userAgent: string): PhonePlatform | null {
  if (/iPhone|iPad|iPod/i.test(userAgent)) return "ios";
  if (/Android/i.test(userAgent)) return "android";
  return null;
}

/**
 * Посилання, що відкриває саме цей банк, або null, якщо на платформі його немає.
 * Android: якщо застосунку немає, браузер повертає на fallbackUrl (нашу ж сторінку).
 */
export function buildBankUrl(
  bank: BankApp,
  platform: PhonePlatform,
  orderRef: string,
  fallbackUrl: string
): string | null {
  const payload = buildNbuPayload(orderRef);
  if (platform === "ios") return bank.iosPrefix ? `${bank.iosPrefix}${payload}` : null;
  if (!bank.androidPackage) return null;
  return `intent://${NBU_QR_HOST_PATH}${payload}#Intent;scheme=https;package=${bank.androidPackage};`
    + `S.browser_fallback_url=${encodeURIComponent(fallbackUrl)};end`;
}
