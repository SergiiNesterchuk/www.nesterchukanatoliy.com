/**
 * KeyCRM status → site public status mapping.
 * 7 global statuses: new, awaiting_payment, approval, production, delivery, completed, cancelled
 *
 * Dynamic mapping: fetches statuses from KeyCRM API GET /order/statuses,
 * maps status names to public statuses via keyword matching, caches for 1 hour.
 * No manual status_id maintenance needed — new statuses auto-map by name.
 */

import { createLogger } from "./logger";

const logger = createLogger("KeyCRM:StatusMap");

export type PublicOrderStatus = "new" | "awaiting_payment" | "approval" | "production" | "delivery" | "completed" | "cancelled";

// ---------------------------------------------------------------------------
// 1. Manual override map (highest priority, for edge cases)
// ---------------------------------------------------------------------------

/**
 * Manual overrides — use ONLY when auto-mapping by name is wrong.
 * Most status_ids should be resolved dynamically via API + name matching.
 */
export const KEYCRM_STATUS_ID_OVERRIDES: Record<number, PublicOrderStatus> = {
  // Verified from production webhook logs:
  19: "cancelled",  // "Скасовано" — confirmed by manual cancel test, group_id=6
  20: "approval",   // "Прийнято" — confirmed from early webhook logs, group_id=2
  21: "awaiting_payment", // "Очікування оплати" — group_id=2 (K-5590 / KeyCRM 4733, 14.12.2026)
};

/**
 * Групи статусів KeyCRM (group_id у довіднику /order/status і status_group_id у замовленні).
 * Надійніше за пошук слів у назві: напр. системний "delivered" — група 4 (доставка), а не "виконано".
 */
export const KEYCRM_STATUS_GROUPS: Record<number, PublicOrderStatus> = {
  1: "new",
  2: "approval",
  3: "production",
  4: "delivery",
  5: "completed",
  6: "cancelled",
};

/**
 * Українські назви системних статусів KeyCRM: API віддає для них технічний alias замість назви.
 * Власні статуси магазину (напр. «Очікування оплати») приходять з людською назвою.
 */
const KEYCRM_SYSTEM_STATUS_NAMES: Record<string, string> = {
  new: "Новий",
  presence_confirmed: "Наявність підтверджено",
  waiting_for_email_response: "Очікування відповіді",
  transferred_to_production: "Передано у виробництво",
  manufacturing: "Виготовляється",
  manufactured: "Виготовлено",
  delivered_to_delivery: "Передано в доставку",
  departing: "Відправляється",
  in_transit: "У дорозі",
  delivered: "Доставлено",
  completed: "Виконано",
  incorrect_data: "Некоректні дані",
  underbid: "Не влаштувала ціна",
  not_available: "Немає в наявності",
  canceled: "Скасовано",
  cancelled: "Скасовано",
};

/** Людська назва статусу: системний alias → українська назва, інакше як у KeyCRM. */
export function humanKeycrmStatusName(name: string): string {
  return KEYCRM_SYSTEM_STATUS_NAMES[name] || name;
}

const AWAITING_PAYMENT_KEYWORDS = ["очікування оплати", "очікує оплати", "очікування передоплати", "очікування авансу", "awaiting_payment", "waiting_for_payment"];

/**
 * Статус сайту для статусу KeyCRM: ручний override → «очікування оплати» за назвою →
 * група KeyCRM → слова в назві (запасний варіант, коли групи немає).
 */
function resolvePublicStatus(id: number | undefined, name: string, groupId: number | undefined): PublicOrderStatus | undefined {
  if (id && KEYCRM_STATUS_ID_OVERRIDES[id]) return KEYCRM_STATUS_ID_OVERRIDES[id];
  const lower = name.toLowerCase();
  if (AWAITING_PAYMENT_KEYWORDS.some((kw) => lower.includes(kw))) return "awaiting_payment";
  if (groupId && KEYCRM_STATUS_GROUPS[groupId]) return KEYCRM_STATUS_GROUPS[groupId];
  return matchNameToPublicStatus(name);
}

// ---------------------------------------------------------------------------
// 2. Name-based keyword rules (used for both dynamic and direct matching)
// ---------------------------------------------------------------------------

const KEYCRM_STATUS_NAME_RULES: Array<{ keywords: string[]; status: PublicOrderStatus }> = [
  {
    keywords: [
      "скасовано", "відмінено", "відмовлено",
      "не оплачено", "не влаштувала ціна", "не влаштувала доставка",
      "не влаштувала", "недозвон", "немає в наявності",
      "incorrect_data", "underbid", "not_available",
      "cancelled", "canceled", "refund",
    ],
    status: "cancelled",
  },
  {
    keywords: [
      "доставка", "доставляється",
      "відправлен", "передано в доставку", "передано у доставку",
      "у дорозі", "в дорозі", "створена накладна",
      "departing",
      "delivery", "shipped", "transit", "sending",
    ],
    status: "delivery",
  },
  {
    keywords: [
      "виконано", "виконаний",
      "доставлено", "отримано", "завершено",
      "completed", "delivered", "done", "finished",
    ],
    status: "completed",
  },
  {
    keywords: [
      "виробництво", "виготов", "виготовлено", "виготовляється",
      "збирається", "передано у виробництво", "передано в виробництво",
      "manufactured",
      "production", "manufacturing", "assembling",
    ],
    status: "production",
  },
  {
    // Раніше за "approval": інакше "Очікування оплати" ловилось словом "очікування"
    keywords: AWAITING_PAYMENT_KEYWORDS,
    status: "awaiting_payment",
  },
  {
    keywords: [
      "погодження", "прийнято", "прийнятий",
      "очікування", "узгодження",
      "підтверджен", "підтверджено",
      "оплачена попередня", "waiting_for_email",
      "approval", "confirm", "accepted", "pending",
    ],
    status: "approval",
  },
  {
    keywords: ["новий", "нове", "новое", "new"],
    status: "new",
  },
];

/** Match a status name to a public status using keyword rules */
function matchNameToPublicStatus(name: string): PublicOrderStatus | undefined {
  if (!name) return undefined;
  const lower = name.toLowerCase();
  for (const rule of KEYCRM_STATUS_NAME_RULES) {
    if (rule.keywords.some((kw) => lower.includes(kw))) {
      return rule.status;
    }
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// 3. Dynamic cache — fetched from KeyCRM API
// ---------------------------------------------------------------------------

interface KeycrmStatusEntry {
  id: number;
  name: string;
  groupId: number | undefined;
  mapped: PublicOrderStatus | undefined;
}

let dynamicCache: Record<number, KeycrmStatusEntry> = {};
let cacheTimestamp = 0;
const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour
let fetchInProgress = false;

/** Refresh dynamic status cache from KeyCRM API */
export async function refreshStatusCache(): Promise<void> {
  const apiKey = process.env.KEYCRM_API_KEY;
  const baseUrl = (process.env.KEYCRM_BASE_URL || "https://openapi.keycrm.app/v1").trim().replace(/\/+$/, "");

  if (!apiKey || fetchInProgress) return;
  fetchInProgress = true;

  try {
    // Довідник віддається сторінками (за замовчуванням по 15) — читаємо всі
    const rawStatuses: Array<Record<string, unknown>> = [];
    for (let page = 1; page <= 10; page++) {
      const res = await fetch(`${baseUrl}/order/status?limit=50&page=${page}`, {
        headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
      });
      if (!res.ok) break;
      const json = await res.json();
      const items: Array<Record<string, unknown>> = Array.isArray(json) ? json : Array.isArray(json.data) ? json.data : [];
      rawStatuses.push(...items);
      if (Array.isArray(json) || !json.next_page_url || items.length === 0) break;
    }
    logger.info("Status cache: fetched from API", { endpoint: "/order/status", count: rawStatuses.length });

    if (rawStatuses.length === 0) {
      logger.warn("Status cache: could not fetch statuses from KeyCRM API");
      return;
    }

    // Build cache: map each status name to a public status
    const newCache: Record<number, KeycrmStatusEntry> = {};
    for (const raw of rawStatuses) {
      const id = Number(raw.id);
      const name = humanKeycrmStatusName(String(raw.name || raw.title || ""));
      if (!id || !name) continue;
      const groupId = Number(raw.group_id) || undefined;

      const mapped = resolvePublicStatus(id, name, groupId);
      newCache[id] = { id, name, groupId, mapped };

      if (!mapped) {
        logger.warn("Status cache: unmapped status", { id, name });
      }
    }

    dynamicCache = newCache;
    cacheTimestamp = Date.now();

    logger.info("Status cache: built", {
      total: Object.keys(newCache).length,
      mapped: Object.values(newCache).filter((e) => e.mapped).length,
      unmapped: Object.values(newCache).filter((e) => !e.mapped).map((e) => `${e.id}:${e.name}`),
    });
  } catch (e) {
    logger.error("Status cache: refresh failed", { error: e instanceof Error ? e.message : String(e) });
  } finally {
    fetchInProgress = false;
  }
}

/** Ensure cache is fresh, refresh if stale */
async function ensureCache(): Promise<void> {
  if (Date.now() - cacheTimestamp > CACHE_TTL_MS) {
    await refreshStatusCache();
  }
}

// ---------------------------------------------------------------------------
// 4. Main mapping function
// ---------------------------------------------------------------------------

/**
 * Map a KeyCRM status to one of 6 public statuses.
 *
 * Priority:
 *   1. Manual override (KEYCRM_STATUS_ID_OVERRIDES)
 *   2. Dynamic cache (fetched from API, matched by name)
 *   3. Direct statusName keyword match
 *   4. undefined (unknown — caller preserves current status)
 */
export async function mapKeycrmToPublicStatusAsync(
  statusId?: number,
  statusName?: string,
  statusGroupId?: number,
): Promise<PublicOrderStatus | undefined> {
  // 1. Manual override
  if (statusId && KEYCRM_STATUS_ID_OVERRIDES[statusId]) {
    return KEYCRM_STATUS_ID_OVERRIDES[statusId];
  }

  // 2. Dynamic cache (refresh if stale)
  await ensureCache();
  if (statusId && dynamicCache[statusId]) {
    const entry = dynamicCache[statusId];
    if (entry.mapped) return entry.mapped;
    // Entry exists but unmapped — log
    logger.warn("mapStatus: status in cache but unmapped", { statusId, name: entry.name });
  }

  // 3. Без довідника: назва / група з самого замовлення
  const resolved = resolvePublicStatus(undefined, statusName || "", statusGroupId);
  if (resolved) return resolved;

  // 4. Unknown
  return undefined;
}

/**
 * Synchronous version — uses cached data only, no API call.
 * Use when async is not possible (e.g., in non-async helpers).
 */
export function mapKeycrmToPublicStatus(
  statusId?: number,
  statusName?: string,
  statusGroupId?: number,
): PublicOrderStatus | undefined {
  // 1. Manual override
  if (statusId && KEYCRM_STATUS_ID_OVERRIDES[statusId]) {
    return KEYCRM_STATUS_ID_OVERRIDES[statusId];
  }

  // 2. Dynamic cache (no refresh — sync only)
  if (statusId && dynamicCache[statusId]?.mapped) {
    return dynamicCache[statusId].mapped;
  }

  // 3. Назва / група з самого замовлення
  return resolvePublicStatus(undefined, statusName || "", statusGroupId);
}

// ---------------------------------------------------------------------------
// 5. Labels and helpers
// ---------------------------------------------------------------------------

export const PUBLIC_STATUS_LABELS: Record<PublicOrderStatus, string> = {
  new: "Нове замовлення",
  awaiting_payment: "Очікує оплати",
  approval: "Прийнято",
  production: "Виробництво",
  delivery: "Доставка",
  completed: "Виконано",
  cancelled: "Скасовано",
};

export function getPublicStatusLabel(status: string): string {
  return PUBLIC_STATUS_LABELS[status as PublicOrderStatus] || status;
}

/** Назва статусу з KeyCRM за id (з кешу /order/status), якщо API замовлення не віддало назву */
export async function getKeycrmStatusName(statusId?: number): Promise<string> {
  if (!statusId) return "";
  await ensureCache();
  return dynamicCache[statusId]?.name || "";
}

/** Get the full dynamic cache for admin/debug endpoint */
export function getStatusCacheSnapshot(): {
  entries: Record<number, KeycrmStatusEntry>;
  age: number;
  overrides: Record<number, PublicOrderStatus>;
} {
  return {
    entries: { ...dynamicCache },
    age: cacheTimestamp ? Date.now() - cacheTimestamp : -1,
    overrides: KEYCRM_STATUS_ID_OVERRIDES,
  };
}
