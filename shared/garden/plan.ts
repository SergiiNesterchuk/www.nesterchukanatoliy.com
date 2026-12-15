/**
 * Розрахунок плану обробок (ТЗ, частина 3). Без доступу до БД — легко тестувати.
 *
 * Для кроку k і препарату p: V = Σ (кількість рослин × літрів на рослину) по рослинах, у чиєму кроці k є p.
 * Пакетиків: n = ceil(V / L_p − 0,05). За сезон — сума n по кроках (залишок пакетика не переноситься).
 * В один бак — лише рослини з однаковою фазою: яблуня й груша разом, кісточкові разом, кущі разом;
 * бордоська 3% — одна на весь сад.
 */
import {
  CULTURES, LABEL_LIMITS, LITERS_PER_PLANT, PREPS, STEPS, cultureByKey, stepPrepsFor,
  type CultureKey, type PrepKey, type Step, type TreeSize,
} from "./data";

export interface PlantRow { culture: CultureKey; size?: TreeSize; count: number }

export interface PlanOptions {
  includePreHarvest?: boolean;          // «Обробка перед збором (Світч)», за замовчуванням увімкнено
  available?: Partial<Record<PrepKey, boolean>>; // наявність у каталозі; false — препарат не пропонуємо
}

export interface PlanStepPrep { prep: PrepKey; liters: number; packs: number; cultures: CultureKey[] }

export interface PlanStep {
  step: Step;
  plants: Array<{ culture: CultureKey; count: number; liters: number }>;
  liters: number;           // розчину на крок (сума по рослинах кроку)
  preps: PlanStepPrep[];
  skipped: Array<{ prep: PrepKey; reason: string }>;
}

export interface Plan {
  steps: PlanStep[];
  totals: Partial<Record<PrepKey, number>>;  // пакетиків (наборів) за сезон
  warnings: string[];
}

/** n = ceil(V / L_p − 0,05) */
export function packsFor(liters: number, litersPerPack: number): number {
  if (liters <= 0) return 0;
  return Math.max(1, Math.ceil(liters / litersPerPack - 0.05));
}

function litersFor(row: PlantRow): number {
  const c = cultureByKey(row.culture);
  return row.count * (c.isBush ? LITERS_PER_PLANT.bush : LITERS_PER_PLANT[row.size || "medium"]);
}

export function buildPlan(rows: PlantRow[], options: PlanOptions = {}): Plan {
  const includePreHarvest = options.includePreHarvest ?? true;
  const plants = rows.filter((r) => r.count > 0);
  const steps: PlanStep[] = [];
  const totals: Partial<Record<PrepKey, number>> = {};
  const usesPerCulture = new Map<string, number>(); // `${prep}:${culture}` → обробок за сезон

  for (const step of STEPS) {
    if (step.optional && !includePreHarvest) continue;
    const stepRows = plants.filter((r) => {
      const c = cultureByKey(r.culture);
      return (step.group === "all" || step.group === c.group) && (!step.cultures || step.cultures.includes(r.culture));
    });
    if (stepRows.length === 0) continue;

    // Рослини кроку (згорнуто за культурою)
    const byCulture = new Map<CultureKey, { count: number; liters: number }>();
    for (const r of stepRows) {
      const cur = byCulture.get(r.culture) || { count: 0, liters: 0 };
      byCulture.set(r.culture, { count: cur.count + r.count, liters: cur.liters + litersFor(r) });
    }

    const planStep: PlanStep = {
      step,
      plants: [...byCulture].map(([culture, v]) => ({ culture, ...v })),
      liters: [...byCulture.values()].reduce((s, v) => s + v.liters, 0),
      preps: [],
      skipped: [],
    };

    const prepKeys = [...new Set(step.preps.map((p) => p.prep))];
    for (const prep of prepKeys) {
      const cultures = [...byCulture.keys()].filter((c) => stepPrepsFor(step, c).includes(prep));
      if (cultures.length === 0) continue;
      if (options.available && options.available[prep] === false) {
        planStep.skipped.push({ prep, reason: "немає в наявності" });
        continue;
      }
      const liters = cultures.reduce((s, c) => s + byCulture.get(c)!.liters, 0);
      const packs = packsFor(liters, PREPS[prep].litersPerPack);
      planStep.preps.push({ prep, liters, packs, cultures });
      totals[prep] = (totals[prep] || 0) + packs;
      for (const c of cultures) usesPerCulture.set(`${prep}:${c}`, (usesPerCulture.get(`${prep}:${c}`) || 0) + 1);
    }
    if (planStep.preps.length > 0 || planStep.skipped.length > 0) steps.push(planStep);
  }

  const warnings: string[] = [];
  for (const limit of LABEL_LIMITS) {
    const uses = usesPerCulture.get(`${limit.prep}:${limit.culture}`) || 0;
    if (uses > limit.maxPerSeason) warnings.push(`${limit.text} (у плані: ${uses})`);
  }
  return { steps, totals, warnings };
}

export interface PriceList { [prep: string]: number | undefined } // копійки за пакетик / набір

export interface PlanCost { items: Array<{ prep: PrepKey; packs: number; price: number; sum: number }>; subtotal: number; discount: number; total: number }

/** Сума плану: ціни з каталогу; −5%, якщо весь сезон одним замовленням. */
export function planCost(totals: Partial<Record<PrepKey, number>>, prices: PriceList, wholeSeason: boolean): PlanCost {
  const items = (Object.entries(totals) as Array<[PrepKey, number]>)
    .filter(([, packs]) => packs > 0)
    .map(([prep, packs]) => ({ prep, packs, price: prices[prep] ?? 0, sum: (prices[prep] ?? 0) * packs }));
  const subtotal = items.reduce((s, i) => s + i.sum, 0);
  const discount = wholeSeason ? Math.round(subtotal * 0.05) : 0;
  return { items, subtotal, discount, total: subtotal - discount };
}

/** Пакетики одного кроку (для «Купити лише цей обробіток»). */
export function stepTotals(step: PlanStep): Partial<Record<PrepKey, number>> {
  return Object.fromEntries(step.preps.map((p) => [p.prep, p.packs]));
}

export const ALL_CULTURES = CULTURES.map((c) => c.key);
