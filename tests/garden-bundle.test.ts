import { test } from "node:test";
import assert from "node:assert/strict";
import { buildPlan } from "@/shared/garden/plan";
import { appleSetTier, linesTotal, seasonDiscountPrices, seasonDiscountRequirement, seasonLines, setSku, stepLines, type GardenCatalog } from "@/shared/garden/bundle";
import { PREPS, type PrepKey } from "@/shared/garden/data";
import type { CatalogPrep } from "@/shared/garden/catalog-types";

const item = (sku: string, price: number): CatalogPrep => ({ productId: `p-${sku}`, productSlug: sku, name: sku, sku, price, imageUrl: null, stockStatus: "in_stock", maxQuantity: null });
const PRICES: Record<PrepKey, number> = { bordeaux: 50000, horus: 4500, skor: 3800, switch: 14600, tiovit: 2500, engio: 4200, aktara: 4000, proklaim: 4800, miravis: 7000, topaz: 3000, aktelik: 3200 };
const preps = Object.fromEntries((Object.keys(PREPS) as PrepKey[]).map((k) => [k, item(PREPS[k].sku, PRICES[k])]));
const noSets: GardenCatalog = { preps, sets: {} };
const withSets: GardenCatalog = {
  preps,
  sets: Object.fromEntries([["1", 50000], ["2", 14900], ["3", 10900], ["4", 12900], ["5", 17900], ["SEZON", 106600]].map(([c, p]) => [setSku(c as string, 5), item(setSku(c as string, 5), p as number)])),
};

const example = [
  { culture: "pear" as const, size: "medium" as const, count: 4 },
  { culture: "apple" as const, size: "medium" as const, count: 1 },
  { culture: "plum" as const, size: "medium" as const, count: 1 },
  { culture: "apricot" as const, size: "medium" as const, count: 1 },
  { culture: "currant" as const, count: 3 },
];

test("«Купити все на сезон» для контрольного прикладу: 23 пакетики + 1 набір бордоської", () => {
  const plan = buildPlan(example);
  const lines = seasonLines(plan, noSets, appleSetTier(example, plan));
  const packets = lines.filter((l) => l.item.sku !== PREPS.bordeaux.sku).reduce((s, l) => s + l.qty, 0);
  assert.equal(packets, 23);
  assert.equal(lines.find((l) => l.item.sku === PREPS.bordeaux.sku)?.qty, 1);
  const withSwitch = linesTotal(lines, false).full;
  const noSwitchPlan = buildPlan(example, { includePreHarvest: false });
  const noSwitch = linesTotal(seasonLines(noSwitchPlan, noSets, null), false).full;
  assert.equal(withSwitch - noSwitch, 3 * 14600, "різниця — рівно 3 пакетики Світчу");
});

test("−5% лише якщо в кошику весь сезон (кожного пакетика не менше, ніж за планом)", () => {
  const plan = buildPlan(example);
  const required = seasonDiscountRequirement(seasonLines(plan, noSets, null));
  assert.equal(required[PREPS.horus.sku], 6);
  assert.equal(required[PREPS.bordeaux.sku], 1);
  const cart = Object.entries(required).map(([sku, quantity]) => ({ sku, quantity, price: preps[(Object.keys(PREPS) as PrepKey[]).find((k) => PREPS[k].sku === sku)!]!.price }));
  const prices = seasonDiscountPrices(cart, required)!;
  assert.equal(prices[PREPS.horus.sku], 4275);
  // Прибрали один Хорус — уже не весь сезон, знижки немає
  const partial = cart.map((c) => (c.sku === PREPS.horus.sku ? { ...c, quantity: 5 } : c));
  assert.equal(seasonDiscountPrices(partial, required), null);
});

test("лише яблуні й план вкладається в набір «до 5» — ціна готового набору", () => {
  const rows = [{ culture: "apple" as const, size: "medium" as const, count: 5 }];
  const plan = buildPlan(rows);
  assert.equal(appleSetTier(rows, plan), 5);
  const lines = seasonLines(plan, withSets, 5);
  assert.deepEqual(lines.map((l) => `${l.item.sku}×${l.qty}`), [`${setSku("SEZON", 5)}×1`, `${PREPS.switch.sku}×2`]);
  // «Купити лише цей обробіток» — набір кроку
  const pink = plan.steps.find((s) => s.step.id === "pome-2")!;
  assert.deepEqual(stepLines(pink, withSets, 5).map((l) => l.item.sku), [setSku("2", 5)]);
  // Великі дерева не вкладаються в набір (8 л × 5 = 40 л → 4 пакетики > 2) — пакетики
  const big = [{ culture: "apple" as const, size: "large" as const, count: 5 }];
  assert.equal(appleSetTier(big, buildPlan(big)), null);
  // Є груша — набір лише для яблуні, не підставляємо
  const mixed = [...rows, { culture: "pear" as const, size: "medium" as const, count: 1 }];
  assert.equal(appleSetTier(mixed, buildPlan(mixed)), null);
});
