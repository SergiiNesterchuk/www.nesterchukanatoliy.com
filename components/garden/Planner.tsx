"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, ArrowRight, Minus, Plus, ShoppingCart, PlayCircle, Save, Trash2, AlertTriangle, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useCartStore } from "@/hooks/useCart";
import { formatPrice } from "@/shared/money";
import { cn } from "@/shared/cn";
import { CULTURES, PHASES, PREPS, SIZE_LABELS, cultureByKey, type CultureKey, type TreeSize } from "@/shared/garden/data";
import { buildPlan, type PlantRow } from "@/shared/garden/plan";
import { appleSetTier, linesTotal, seasonDiscountRequirement, seasonLines, stepLines, type CartLine, type GardenCatalog } from "@/shared/garden/bundle";
import { quotesFor, youtubeUrl } from "@/shared/garden/anatoliy";
import { currentSeason, markSeasonOrder, readStoredPlan, writeStoredPlan, type StoredPlan } from "@/shared/garden/planner-state";

type Rows = Partial<Record<CultureKey, Array<{ size: TreeSize; count: number }>>>;
type Counts = Partial<Record<CultureKey, number>>;

const GROUP_TITLE = { all: "Весь сад", pome: "Яблуня й груша", stone: "Кісточкові", bush: "Кущі" } as const;

function toPlants(counts: Counts, rows: Rows): PlantRow[] {
  const plants: PlantRow[] = [];
  for (const c of CULTURES) {
    const n = counts[c.key] || 0;
    if (n <= 0) continue;
    if (c.isBush) { plants.push({ culture: c.key, count: n }); continue; }
    const r = rows[c.key];
    if (r && r.reduce((s, x) => s + x.count, 0) === n) r.filter((x) => x.count > 0).forEach((x) => plants.push({ culture: c.key, size: x.size, count: x.count }));
    else plants.push({ culture: c.key, size: "medium", count: n });
  }
  return plants;
}

function fromPlants(plants: PlantRow[]): { counts: Counts; rows: Rows } {
  const counts: Counts = {};
  const rows: Rows = {};
  for (const p of plants) {
    counts[p.culture] = (counts[p.culture] || 0) + p.count;
    if (!cultureByKey(p.culture).isBush) (rows[p.culture] ||= []).push({ size: p.size || "medium", count: p.count });
  }
  return { counts, rows };
}

function Stepper({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) {
  return (
    <div className="flex items-center gap-1">
      <button type="button" aria-label={`${label}: менше`} onClick={() => onChange(Math.max(0, value - 1))} className="h-8 w-8 rounded-lg border bg-white flex items-center justify-center hover:bg-gray-50"><Minus className="h-4 w-4" /></button>
      <span className="w-8 text-center font-semibold tabular-nums">{value}</span>
      <button type="button" aria-label={`${label}: більше`} onClick={() => onChange(Math.min(500, value + 1))} className="h-8 w-8 rounded-lg border bg-white flex items-center justify-center hover:bg-gray-50"><Plus className="h-4 w-4" /></button>
    </div>
  );
}

export function Planner({ catalog }: { catalog: GardenCatalog }) {
  const router = useRouter();
  const search = useSearchParams();
  const addItem = useCartStore((s) => s.addItem);
  const [screen, setScreen] = useState<1 | 2 | 3>(1);
  const [counts, setCounts] = useState<Counts>({});
  const [rows, setRows] = useState<Rows>({});
  const [includePreHarvest, setIncludePreHarvest] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [added, setAdded] = useState("");

  // План із браузера (або з кабінету, якщо увійшли); ?culture=… — підставити культуру зі сторінки культури
  useEffect(() => {
    const stored = readStoredPlan();
    let initial = stored ? fromPlants(stored.plants) : { counts: {} as Counts, rows: {} as Rows };
    const fromCulture = CULTURES.find((c) => c.slug === search.get("culture"));
    if (fromCulture && !initial.counts[fromCulture.key]) initial = { ...initial, counts: { ...initial.counts, [fromCulture.key]: 1 } };
    /* eslint-disable react-hooks/set-state-in-effect -- відновлення стану з localStorage після гідратації */
    setCounts(initial.counts);
    setRows(initial.rows);
    if (stored) setIncludePreHarvest(stored.includePreHarvest);
    if (stored && search.get("save") === "1") setScreen(3);
    setLoaded(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [search]);

  const plants = useMemo(() => toPlants(counts, rows), [counts, rows]);
  const stored: StoredPlan = useMemo(() => ({ season: currentSeason(), plants, includePreHarvest }), [plants, includePreHarvest]);
  useEffect(() => { if (loaded) writeStoredPlan(stored); }, [loaded, stored]);

  const available = useMemo(() => Object.fromEntries(Object.keys(PREPS).map((k) => [k, !!catalog.preps[k as keyof typeof catalog.preps]])), [catalog]);
  const plan = useMemo(() => buildPlan(plants, { includePreHarvest, available }), [plants, includePreHarvest, available]);
  const tier = useMemo(() => appleSetTier(plants, plan), [plants, plan]);
  const allLines = useMemo(() => seasonLines(plan, catalog, tier), [plan, catalog, tier]);
  const season = linesTotal(allLines, true);
  const fullPrice = linesTotal(allLines, false);
  const steps = [...plan.steps].sort((a, b) => a.step.window.from.localeCompare(b.step.window.from) || a.step.n - b.step.n);
  const treeCultures = CULTURES.filter((c) => !c.isBush && (counts[c.key] || 0) > 0);
  const anything = plants.length > 0;

  const put = (lines: CartLine[]) => {
    for (const l of lines) addItem({
      productId: l.item.productId, productSlug: l.item.productSlug, name: l.item.name, sku: l.item.sku, price: l.item.price,
      imageUrl: l.item.imageUrl, stockStatus: l.item.stockStatus, maxQuantity: l.item.maxQuantity,
    }, l.qty);
  };
  const buyAll = () => {
    put(allLines);
    markSeasonOrder(stored, seasonDiscountRequirement(allLines));
    setAdded("Увесь сезон у кошику. Знижка −5% на пакетики — при оформленні.");
  };

  // «Зберегти план у кабінет»: без входу — на вхід і назад (план чекає в браузері)
  const savePlan = async () => {
    setSaveState("saving");
    try {
      const res = await fetch("/api/garden/plan", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(stored) });
      if (res.status === 401) {
        router.push(`/account/login?callbackUrl=${encodeURIComponent("/zakhyst-sadu/pidbir?save=1")}`);
        return;
      }
      setSaveState(res.ok ? "saved" : "error");
    } catch {
      setSaveState("error");
    }
  };
  // Повернулись із входу (?save=1) — зберегти план у кабінет автоматично
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (loaded && search.get("save") === "1" && anything && saveState === "idle") void savePlan();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded]);

  const setCount = (key: CultureKey, v: number) => {
    setCounts((c) => ({ ...c, [key]: v }));
    setRows((r) => ({ ...r, [key]: [{ size: "medium", count: v }] }));
  };
  const goNext = () => setScreen(screen === 1 && treeCultures.length > 0 ? 2 : 3);
  const updateRows = (key: CultureKey, next: Array<{ size: TreeSize; count: number }>) => {
    setRows((r) => ({ ...r, [key]: next }));
    setCounts((c) => ({ ...c, [key]: next.reduce((s, x) => s + x.count, 0) }));
  };

  const steps123 = ["Що росте", "Які вони", "Ваш план"];
  return (
    <div className="space-y-6">
      <ol className="flex gap-2 text-sm" aria-label="Кроки підбору">
        {steps123.map((t, i) => (
          <li key={t} className={cn("flex-1 rounded-full px-3 py-1.5 text-center border", screen === i + 1 ? "bg-green-600 text-white border-green-600" : "bg-white text-gray-500")}>{i + 1}. {t}</li>
        ))}
      </ol>

      {screen === 1 && (
        <section>
          <h2 className="text-xl font-bold text-gray-900 mb-3">Що у вас росте?</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {CULTURES.map((c) => (
              <div key={c.key} className={cn("rounded-xl border bg-white p-3 flex flex-col items-center gap-2", (counts[c.key] || 0) > 0 && "border-green-500 ring-1 ring-green-500")}>
                <span className="text-4xl leading-none" aria-hidden>{c.emoji}</span>
                <span className="font-semibold text-gray-900">{c.name}</span>
                <Stepper value={counts[c.key] || 0} onChange={(v) => setCount(c.key, v)} label={c.name} />
                <span className="text-xs text-gray-400">{c.isBush ? "кущів" : "дерев"}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {screen === 2 && (
        <section className="space-y-4">
          <h2 className="text-xl font-bold text-gray-900">Які вони?</h2>
          <p className="text-sm text-gray-500">Від розміру залежить, скільки розчину потрібно: молоде — 2 л, середнє — 4 л, велике — 8 л на дерево. Для кущів — 1 л, їх не питаємо.</p>
          {treeCultures.map((c) => {
            const r = rows[c.key] && rows[c.key]!.reduce((s, x) => s + x.count, 0) === counts[c.key] ? rows[c.key]! : [{ size: "medium" as TreeSize, count: counts[c.key] || 0 }];
            return (
              <div key={c.key} className="rounded-xl border bg-white p-4 space-y-3">
                <div className="font-semibold text-gray-900">{c.emoji} {c.name} — {r.reduce((s, x) => s + x.count, 0)} шт.</div>
                {r.map((row, i) => (
                  <div key={i} className="flex flex-wrap items-center gap-3">
                    <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={`${c.name}: розмір`}>
                      {(Object.keys(SIZE_LABELS) as TreeSize[]).map((k) => (
                        <button key={k} type="button" role="radio" aria-checked={row.size === k}
                          onClick={() => updateRows(c.key, r.map((x, j) => (j === i ? { ...x, size: k } : x)))}
                          className={cn("px-3 py-1.5 rounded-full text-sm border", row.size === k ? "bg-green-600 text-white border-green-600" : "bg-white text-gray-700 border-gray-300")}>
                          {SIZE_LABELS[k].title} <span className={row.size === k ? "text-green-100" : "text-gray-400"}>· {SIZE_LABELS[k].hint}</span>
                        </button>
                      ))}
                    </div>
                    <Stepper value={row.count} onChange={(v) => updateRows(c.key, r.map((x, j) => (j === i ? { ...x, count: v } : x)))} label={`${c.name}, ${SIZE_LABELS[row.size].title}`} />
                    {r.length > 1 && (
                      <button type="button" aria-label="Прибрати рядок" onClick={() => updateRows(c.key, r.filter((_, j) => j !== i))} className="p-1.5 text-gray-400 hover:text-red-600"><Trash2 className="h-4 w-4" /></button>
                    )}
                  </div>
                ))}
                <button type="button" onClick={() => updateRows(c.key, [...r, { size: r.some((x) => x.size === "young") ? "large" : "young", count: 1 }])}
                  className="text-sm text-green-700 hover:underline">+ Є дерева іншого розміру</button>
              </div>
            );
          })}
        </section>
      )}

      {screen === 3 && (
        <section className="space-y-4">
          <h2 className="text-xl font-bold text-gray-900">Ваш план на сезон {stored.season}</h2>
          {!anything ? (
            <p className="text-gray-500">Додайте хоча б одну культуру на першому кроці.</p>
          ) : (
            <>
              <div className="rounded-xl border-2 border-green-600 bg-green-50 p-4 flex flex-wrap items-center gap-4 justify-between">
                <div>
                  <div className="text-sm text-gray-600">Увесь сезон: {steps.length} обробок</div>
                  <div className="text-2xl font-bold text-gray-900">
                    {formatPrice(season.total)}
                    {season.total < fullPrice.total && <span className="ml-2 text-base font-normal text-gray-400 line-through">{formatPrice(fullPrice.total)}</span>}
                  </div>
                  <div className="text-xs text-green-800">−5% на пакетики, якщо весь сезон одним замовленням{tier ? " · готові набори — за ціною набору" : ""}</div>
                </div>
                <Button size="lg" onClick={buyAll} className="gap-2"><ShoppingCart className="h-5 w-5" /> Купити все на сезон</Button>
              </div>
              {added && <div className="flex items-center gap-2 text-sm text-green-700"><CheckCircle2 className="h-4 w-4" /> {added}</div>}

              <label className="flex items-center gap-3 rounded-xl border bg-white p-3 cursor-pointer">
                <input type="checkbox" role="switch" checked={includePreHarvest} onChange={(e) => setIncludePreHarvest(e.target.checked)} className="h-5 w-5 rounded text-green-600" />
                <span className="text-sm"><strong>Обробка перед збором (Світч)</strong> — проти гнилей при зберіганні; не пізніше ніж за 15 днів до збору</span>
              </label>

              {plan.warnings.map((w) => (
                <div key={w} className="flex items-center gap-2 text-sm text-amber-800 bg-amber-50 rounded-lg px-3 py-2"><AlertTriangle className="h-4 w-4" /> {w}</div>
              ))}

              <ol className="space-y-3">
                {steps.map((ps, i) => {
                  const lines = stepLines(ps, catalog, tier);
                  const sum = linesTotal(lines, false).total;
                  const quote = quotesFor(ps.step.group, ps.step.phase)[0];
                  return (
                    <li key={ps.step.id} className="rounded-xl border bg-white p-4 flex flex-col sm:flex-row gap-4">
                      <img src={PHASES[ps.step.phase].photo} alt="" className="w-full sm:w-36 aspect-[4/3] object-cover rounded-lg" />
                      <div className="flex-1 space-y-1.5 text-sm">
                        <div className="text-xs text-gray-400">Крок {i + 1} · {GROUP_TITLE[ps.step.group]}{ps.step.optional ? " · за бажанням" : ""}</div>
                        <div className="text-base font-semibold text-gray-900">{PHASES[ps.step.phase].name} <span className="font-normal text-gray-500">· {ps.step.window.label}</span></div>
                        <div className="text-gray-600">Рослини: {ps.plants.map((p) => `${cultureByKey(p.culture).name} ${p.count}`).join(", ")} · <strong>{ps.liters} л</strong> розчину</div>
                        <div className="text-gray-600">Проти: {ps.step.against}</div>
                        <ul className="text-gray-800">
                          {ps.preps.map((p) => (
                            <li key={p.prep}>• {PREPS[p.prep].name} {PREPS[p.prep].pack} — {p.liters} л → <strong>{p.packs} {p.prep === "bordeaux" ? (p.packs === 1 ? "набір" : "набори") : "пак."}</strong> <span className="text-gray-400">({PREPS[p.prep].dilution})</span></li>
                          ))}
                          {ps.skipped.map((s) => <li key={s.prep} className="text-gray-400">• {PREPS[s.prep].name} — {s.reason}, не пропонуємо</li>)}
                        </ul>
                        <div className="flex flex-wrap items-center gap-3 pt-1">
                          <Button size="sm" variant="outline" onClick={() => { put(lines); setAdded(`«${PHASES[ps.step.phase].name}» у кошику`); }} className="gap-1" disabled={lines.length === 0}>
                            <ShoppingCart className="h-4 w-4" /> Купити лише цей обробіток · {formatPrice(sum)}
                          </Button>
                          {quote && (
                            <a href={youtubeUrl(quote)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-green-700 hover:underline">
                              <PlayCircle className="h-4 w-4" /> Відео Анатолія
                            </a>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ol>

              <div className="rounded-xl border bg-white p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="text-sm text-gray-600">План збережено в цьому браузері. Збережіть у кабінет — і він стане календарем сезону.</div>
                <Button variant="outline" onClick={savePlan} loading={saveState === "saving"} className="gap-2"><Save className="h-4 w-4" /> Зберегти план у кабінет</Button>
                {saveState === "saved" && <div className="w-full text-sm text-green-700 flex items-center gap-1"><CheckCircle2 className="h-4 w-4" /> План збережено в особистому кабінеті</div>}
                {saveState === "error" && <div className="w-full text-sm text-red-600">Не вдалося зберегти. Спробуйте ще раз.</div>}
              </div>
            </>
          )}
        </section>
      )}

      <div className="flex justify-between">
        {screen > 1 ? (
          <Button variant="outline" onClick={() => setScreen(screen === 3 && treeCultures.length > 0 ? 2 : 1)} className="gap-1"><ArrowLeft className="h-4 w-4" /> Назад</Button>
        ) : <span />}
        {screen < 3 && <Button onClick={goNext} disabled={!anything} className="gap-1">Далі <ArrowRight className="h-4 w-4" /></Button>}
      </div>
    </div>
  );
}
