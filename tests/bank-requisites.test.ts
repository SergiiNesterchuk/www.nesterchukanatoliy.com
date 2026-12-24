import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BANK_APPS,
  BANK_REQUISITES,
  buildBankUrl,
  buildNbuPayload,
  buildNbuUrl,
  detectPhonePlatform,
} from "@/shared/bank-requisites";

const FALLBACK = "https://nesterchukanatoliy.com/oplata#rekvizyty";
const decode = (payload: string) => Buffer.from(payload, "base64url").toString("utf8");

test("реквізити посимвольно ті самі, що в повідомленні покупцям", () => {
  assert.equal(BANK_REQUISITES.recipient, "ФОП Нестерчук Анатолій Григорович");
  assert.equal(BANK_REQUISITES.iban, "UA703220010000026003370067504");
  assert.equal(BANK_REQUISITES.taxId, "2614810893");
});

test("контрольна сума IBAN правильна (mod 97 = 1)", () => {
  const { iban } = BANK_REQUISITES;
  assert.equal(iban.length, 29);
  const digits = [...iban.slice(4) + iban.slice(0, 4)].map((c) => parseInt(c, 36)).join("");
  assert.equal(BigInt(digits) % BigInt(97), BigInt(1));
});

test("посилання НБУ збігається з уже перевіреним", () => {
  assert.equal(
    buildNbuUrl(),
    "https://bank.gov.ua/qr/QkNECjAwMgoxClVDVAoK0KTQntCfINCd0LXRgdGC0LXRgNGH0YPQuiDQkNC90LDRgtC-0LvRltC5INCT0YDQuNCz0L7RgNC-0LLQuNGHClVBNzAzMjIwMDEwMDAwMDI2MDAzMzcwMDY3NTA0CgoyNjE0ODEwODkzCgoK0J7Qv9C70LDRgtCwINC30LAg0YLQvtCy0LDRgAo"
  );
});

test("структура платежу: реквізити на своїх місцях, без суми", () => {
  const lines = decode(buildNbuPayload()).split("\n");
  assert.equal(lines.length, 13);
  assert.equal(lines[5], "ФОП Нестерчук Анатолій Григорович");
  assert.equal(lines[6], "UA703220010000026003370067504");
  assert.equal(lines[7], "");
  assert.equal(lines[8], "2614810893");
  assert.equal(lines[11], "Оплата за товар");
});

test("кнопка відкриває саме вибраний банк", () => {
  const byId = (id: string) => BANK_APPS.find((b) => b.id === id)!;
  assert.equal(
    buildBankUrl(byId("privat24"), "ios", FALLBACK),
    `https://www.privat24.ua/rd/send_qr/nbu/${buildNbuPayload()}`
  );
  assert.equal(buildBankUrl(byId("monobank"), "ios", FALLBACK), `https://mbnk.app/qr/${buildNbuPayload()}`);
  assert.equal(
    buildBankUrl(byId("monobank"), "android", FALLBACK),
    `intent://bank.gov.ua/qr/${buildNbuPayload()}#Intent;scheme=https;package=com.ftband.mono;S.browser_fallback_url=https%3A%2F%2Fnesterchukanatoliy.com%2Foplata%23rekvizyty;end`
  );
  assert.equal(buildBankUrl(byId("pumb"), "ios", FALLBACK), null);
});

test("посилання кожного банку на обох платформах містить ті самі реквізити", () => {
  const payload = buildNbuPayload();
  for (const platform of ["ios", "android"] as const) {
    for (const bank of BANK_APPS) {
      const url = buildBankUrl(bank, platform, FALLBACK);
      if (url) assert.ok(url.includes(payload), `${bank.id} ${platform}`);
    }
  }
});

test("тип телефону визначається за браузером", () => {
  assert.equal(detectPhonePlatform("Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X)"), "ios");
  assert.equal(detectPhonePlatform("Mozilla/5.0 (Linux; Android 15; Pixel 8)"), "android");
  assert.equal(detectPhonePlatform("Mozilla/5.0 (Windows NT 10.0; Win64; x64)"), null);
  assert.equal(detectPhonePlatform(""), null);
});
