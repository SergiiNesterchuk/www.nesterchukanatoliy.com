import { test } from "node:test";
import assert from "node:assert/strict";
import { buildPlan, packsFor, planCost } from "@/shared/garden/plan";

test("формула пакетиків: n = ceil(V / L_p − 0,05)", () => {
  assert.equal(packsFor(31, 30), 1);   // 31 л бордоської — 1 набір
  assert.equal(packsFor(32, 30), 2);
  assert.equal(packsFor(20, 10), 2);
  assert.equal(packsFor(20.6, 10), 3);
  assert.equal(packsFor(4, 10), 1);
  assert.equal(packsFor(0, 10), 0);
});

test("контрольний приклад ТЗ: 4 груші, яблуня, слива, абрикос (середні) і 3 кущі смородини", () => {
  const plan = buildPlan([
    { culture: "pear", size: "medium", count: 4 },
    { culture: "apple", size: "medium", count: 1 },
    { culture: "plum", size: "medium", count: 1 },
    { culture: "apricot", size: "medium", count: 1 },
    { culture: "currant", count: 3 },
  ]);
  assert.deepEqual(plan.totals, {
    bordeaux: 1, horus: 6, skor: 4, tiovit: 3, switch: 3, engio: 2, topaz: 2, aktelik: 1, proklaim: 1, aktara: 1,
  });
  const packets = Object.entries(plan.totals).filter(([k]) => k !== "bordeaux").reduce((s, [, n]) => s + (n || 0), 0);
  assert.equal(packets, 23);
  const bordeaux = plan.steps.find((s) => s.step.id === "all-1")!;
  assert.equal(bordeaux.liters, 31);
  assert.deepEqual(plan.warnings, []);
});

test("без «перед збором» Світч не потрібен", () => {
  const plan = buildPlan([{ culture: "apple", size: "medium", count: 1 }], { includePreHarvest: false });
  assert.equal(plan.totals.switch, undefined);
});

test("препарат, якого немає в наявності, не пропонуємо", () => {
  const plan = buildPlan([{ culture: "apple", size: "medium", count: 1 }], { available: { aktara: false } });
  assert.equal(plan.totals.aktara, undefined);
  assert.ok(plan.steps.some((s) => s.skipped.some((x) => x.prep === "aktara")));
});

test("черешня: Хорус у межах етикетки (не більше 3 за сезон), Міравіс і Проклейм лише де треба", () => {
  const plan = buildPlan([{ culture: "sweet_cherry", size: "large", count: 1 }, { culture: "plum", size: "large", count: 1 }]);
  assert.deepEqual(plan.warnings, []);
  assert.equal(plan.totals.miravis, 2);   // лише черешня: 8 л / 5 л → 2
  assert.equal(plan.totals.proklaim, 1);  // лише черешня, 8 л
  assert.equal(plan.totals.horus, 4);     // 16 л × 2 обробки
});

test("сума: ціни з каталогу, −5% за весь сезон", () => {
  const cost = planCost({ horus: 2, bordeaux: 1 }, { horus: 4500, bordeaux: 50000 }, true);
  assert.equal(cost.subtotal, 59000);
  assert.equal(cost.discount, 2950);
  assert.equal(cost.total, 56050);
});
