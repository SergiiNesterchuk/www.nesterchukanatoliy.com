/**
 * Що класти в кошик за планом: пакетики або готові набори «до 5 / до 15 дерев», і знижка −5% за весь сезон.
 * Без доступу до БД (каталог передається параметром) — однаково працює в браузері й на сервері.
 */
import type { CatalogPrep, PrepCatalog } from "./catalog-types";
import type { PrepKey } from "./data";
import type { Plan, PlanStep, PlantRow } from "./plan";

/** Готові набори (поки лише тестові для яблуні): крок плану → код набору в артикулі. */
const APPLE_SET_STEPS: Record<string, string> = { "all-1": "1", "pome-2": "2", "pome-3": "3", "pome-4": "4", "pome-5": "5" };
export const setSku = (code: string, tier: 5 | 15) => `TEST-SYN-${code}-${tier}`;
export const SEASON_DISCOUNT = 0.05;

export interface GardenCatalog { preps: PrepCatalog; sets: Record<string, CatalogPrep> }

export interface CartLine { item: CatalogPrep; qty: number; kind: "prep" | "set"; prep?: PrepKey }

/** Рівень готового набору, якщо в саду лише яблуні й план вкладається в набір; інакше null. */
export function appleSetTier(rows: PlantRow[], plan: Plan): 5 | 15 | null {
  const active = rows.filter((r) => r.count > 0);
  if (active.length === 0 || active.some((r) => r.culture !== "apple")) return null;
  const trees = active.reduce((s, r) => s + r.count, 0);
  const tier: 5 | 15 | null = trees <= 5 ? 5 : trees <= 15 ? 15 : null;
  if (!tier) return null;
  // Набір: по 2 (до 5) або 6 (до 15) пакетиків кожного препарату; бордоської 1 або 2 набори
  const fits = plan.steps.filter((s) => APPLE_SET_STEPS[s.step.id]).every((s) =>
    s.preps.every((p) => p.packs <= (p.prep === "bordeaux" ? (tier === 5 ? 1 : 2) : tier === 5 ? 2 : 6)));
  return fits ? tier : null;
}

function prepLines(step: PlanStep, catalog: GardenCatalog): CartLine[] {
  return step.preps
    .filter((p) => catalog.preps[p.prep])
    .map((p) => ({ item: catalog.preps[p.prep]!, qty: p.packs, kind: "prep" as const, prep: p.prep }));
}

/** «Купити лише цей обробіток». */
export function stepLines(step: PlanStep, catalog: GardenCatalog, tier: 5 | 15 | null): CartLine[] {
  const code = APPLE_SET_STEPS[step.step.id];
  const set = tier && code ? catalog.sets[setSku(code, tier)] : undefined;
  return set ? [{ item: set, qty: 1, kind: "set" }] : prepLines(step, catalog);
}

/** «Купити все на сезон»: сезонний набір (якщо вкладається) + решта пакетиками; однакові товари згорнуто. */
export function seasonLines(plan: Plan, catalog: GardenCatalog, tier: 5 | 15 | null): CartLine[] {
  const seasonSet = tier ? catalog.sets[setSku("SEZON", tier)] : undefined;
  const coveredBySeason = (s: PlanStep) => !!seasonSet && !!APPLE_SET_STEPS[s.step.id];
  const lines: CartLine[] = seasonSet ? [{ item: seasonSet, qty: 1, kind: "set" }] : [];
  for (const step of plan.steps) {
    if (coveredBySeason(step)) continue;
    for (const line of seasonSet ? prepLines(step, catalog) : stepLines(step, catalog, tier)) {
      const same = lines.find((l) => l.item.productId === line.item.productId);
      if (same) same.qty += line.qty;
      else lines.push({ ...line });
    }
  }
  return lines;
}

/** Товари сезону, на які діє −5% — пакетики й набори бордоської (готові набори мають свою ціну): артикул → кількість. */
export function seasonDiscountRequirement(lines: CartLine[]): Record<string, number> {
  return Object.fromEntries(lines.filter((l) => l.kind === "prep").map((l) => [l.item.sku, l.qty]));
}

/**
 * −5% на пакетики плану, якщо весь сезон в одному замовленні: у кошику кожного пакетика не менше, ніж за планом.
 * Повертає ціну зі знижкою для кожного артикула або null, якщо умова не виконана.
 */
export function seasonDiscountPrices(
  cart: Array<{ sku: string; quantity: number; price: number }>,
  required: Record<string, number>,
): Record<string, number> | null {
  const skus = Object.keys(required);
  if (skus.length === 0) return null;
  const qty = new Map<string, number>();
  for (const i of cart) qty.set(i.sku, (qty.get(i.sku) || 0) + i.quantity);
  if (skus.some((sku) => (qty.get(sku) || 0) < required[sku])) return null;
  const prices: Record<string, number> = {};
  for (const i of cart) if (required[i.sku]) prices[i.sku] = Math.round(i.price * (1 - SEASON_DISCOUNT));
  return prices;
}

export function linesTotal(lines: CartLine[], discount: boolean): { full: number; total: number } {
  let full = 0;
  let total = 0;
  for (const l of lines) {
    const sum = l.item.price * l.qty;
    full += sum;
    total += l.kind === "prep" && discount ? Math.round(l.item.price * (1 - SEASON_DISCOUNT)) * l.qty : sum;
  }
  return { full, total };
}
