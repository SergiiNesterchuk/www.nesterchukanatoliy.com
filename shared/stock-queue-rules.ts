/**
 * Правила черги листів «товар з'явився» без доступу до БД (легко тестувати).
 * Resend (безкоштовний план): 100 листів на день і 3000 на місяць на ВСІ листи сайту.
 * Розсилка бере лише частину ліміту — решта лишається для листів про замовлення і входу.
 */

export interface EmailQuotaConfig {
  dailyLimit: number;   // ліміт Resend на день
  monthlyLimit: number; // ліміт Resend на місяць
  dailyReserve: number; // скільки листів на день лишити для замовлень і входу
}

export function quotaConfigFromEnv(env: Record<string, string | undefined> = process.env): EmailQuotaConfig {
  const num = (v: string | undefined, d: number) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : d;
  };
  return {
    dailyLimit: num(env.RESEND_DAILY_LIMIT, 100),
    monthlyLimit: num(env.RESEND_MONTHLY_LIMIT, 3000),
    dailyReserve: num(env.EMAIL_DAILY_RESERVE, 30),
  };
}

/** Скільки листів «товар з'явився» ще можна надіслати сьогодні. */
export function stockEmailBudget(sent: { today: number; thisMonth: number }, config: EmailQuotaConfig, daysInMonth = 31): number {
  const dailyCap = Math.max(0, config.dailyLimit - config.dailyReserve);
  const monthlyCap = Math.max(0, config.monthlyLimit - config.dailyReserve * daysInMonth);
  return Math.max(0, Math.min(dailyCap - sent.today, monthlyCap - sent.thisMonth));
}

/** Відповідь Resend «ліміт вичерпано» (429) — не помилка, а «відклади на завтра». */
export function isRateLimited(error: { statusCode?: number | null; name?: string } | null | undefined): boolean {
  if (!error) return false;
  if (error.statusCode === 429) return true;
  return ["rate_limit_exceeded", "daily_quota_exceeded", "monthly_quota_exceeded"].includes(error.name || "");
}

const KYIV = "Europe/Kyiv";

function kyivClock(d: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: KYIV, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  }).formatToParts(d);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return { day: get("day"), hour: get("hour"), minute: get("minute"), second: get("second") };
}

/** Початок поточної доби за київським часом. */
export function startOfKyivDay(now: Date): Date {
  const c = kyivClock(now);
  return new Date(now.getTime() - ((c.hour * 60 + c.minute) * 60 + c.second) * 1000 - now.getMilliseconds());
}

/** Початок наступної доби за київським часом (коли знову можна слати після 429). */
export function startOfNextKyivDay(now: Date): Date {
  return startOfKyivDay(new Date(startOfKyivDay(now).getTime() + 30 * 3600 * 1000));
}

/** Початок поточного місяця за київським часом. */
export function startOfKyivMonth(now: Date): Date {
  const day = startOfKyivDay(now);
  const c = kyivClock(now);
  return startOfKyivDay(new Date(day.getTime() - (c.day - 1) * 86400000 + 3 * 3600 * 1000));
}

/** Максимум невдалих спроб (некоректна адреса тощо), після яких підписку пропускаємо. */
export const MAX_STOCK_EMAIL_ATTEMPTS = 5;
/** Через скільки «зайнята» підписка вважається завислою (процес упав посеред відправки). */
export const STOCK_EMAIL_CLAIM_TTL_MS = 15 * 60 * 1000;
