"use client";

import { useMemo, useState } from "react";
import { PlayCircle, ShoppingCart, ShieldAlert, Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useCartStore } from "@/hooks/useCart";
import { formatPrice } from "@/shared/money";
import { cn } from "@/shared/cn";
import {
  PHASES, PREPS, SIZE_LABELS, cultureByKey, stepsForCulture, LITERS_PER_PLANT,
  type CultureKey, type TreeSize,
} from "@/shared/garden/data";
import { buildPlan } from "@/shared/garden/plan";
import { quotesFor, SAFETY_MEMO, youtubeUrl } from "@/shared/garden/anatoliy";
import type { PrepCatalog } from "@/shared/garden/catalog";

export function CulturePhases({ culture, catalog }: { culture: CultureKey; catalog: PrepCatalog }) {
  const c = cultureByKey(culture);
  const steps = stepsForCulture(culture);
  const [count, setCount] = useState(1);
  const [size, setSize] = useState<TreeSize>("medium");
  const [active, setActive] = useState(steps[0]?.id);
  const addItem = useCartStore((s) => s.addItem);

  const available = useMemo(() => Object.fromEntries(Object.keys(PREPS).map((k) => [k, !!catalog[k as keyof typeof catalog]])), [catalog]);
  const plan = useMemo(() => buildPlan([{ culture, size, count }], { available }), [culture, size, count, available]);
  const step = steps.find((s) => s.id === active) || steps[0];
  const planStep = plan.steps.find((s) => s.step.id === step.id);
  const perPlant = c.isBush ? LITERS_PER_PLANT.bush : LITERS_PER_PLANT[size];
  const quotes = quotesFor(step.group, step.phase);
  const stepSum = (planStep?.preps || []).reduce((s, p) => s + (catalog[p.prep]?.price || 0) * p.packs, 0);

  const buyStep = () => {
    for (const p of planStep?.preps || []) {
      const item = catalog[p.prep];
      if (!item) continue;
      addItem({
        productId: item.productId, productSlug: item.productSlug, name: item.name, sku: item.sku, price: item.price,
        imageUrl: item.imageUrl, stockStatus: item.stockStatus, maxQuantity: item.maxQuantity,
      }, p.packs);
    }
  };

  return (
    <div className="space-y-6">
      {/* Скільки рослин */}
      <div className="bg-white rounded-xl border p-4 flex flex-wrap items-center gap-4">
        <div className="text-sm font-medium text-gray-700">Скільки у вас {c.plural}?</div>
        <div className="flex items-center gap-1">
          <button type="button" aria-label="Менше" onClick={() => setCount((v) => Math.max(1, v - 1))} className="h-9 w-9 rounded-lg border flex items-center justify-center hover:bg-gray-50"><Minus className="h-4 w-4" /></button>
          <span className="w-10 text-center font-semibold tabular-nums">{count}</span>
          <button type="button" aria-label="Більше" onClick={() => setCount((v) => Math.min(99, v + 1))} className="h-9 w-9 rounded-lg border flex items-center justify-center hover:bg-gray-50"><Plus className="h-4 w-4" /></button>
        </div>
        {!c.isBush && (
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Розмір дерева">
            {(Object.keys(SIZE_LABELS) as TreeSize[]).map((k) => (
              <button key={k} type="button" role="radio" aria-checked={size === k} onClick={() => setSize(k)}
                className={cn("px-3 py-1.5 rounded-full text-sm border", size === k ? "bg-green-600 text-white border-green-600" : "bg-white text-gray-700 border-gray-300 hover:border-green-500")}>
                {SIZE_LABELS[k].title} <span className={size === k ? "text-green-100" : "text-gray-400"}>· {SIZE_LABELS[k].hint}</span>
              </button>
            ))}
          </div>
        )}
        <div className="text-xs text-gray-500">{perPlant} л розчину на {c.isBush ? "кущ" : "дерево"} за обробку</div>
      </div>

      {/* Смуга фаз */}
      <div className="flex gap-3 overflow-x-auto pb-2 -mx-4 px-4 snap-x" role="tablist" aria-label="Фази обробки">
        {steps.map((s, i) => (
          <button key={s.id} type="button" role="tab" aria-selected={s.id === step.id} onClick={() => setActive(s.id)}
            className={cn("snap-start flex-shrink-0 w-40 rounded-xl border overflow-hidden text-left bg-white transition-shadow",
              s.id === step.id ? "ring-2 ring-green-600 border-green-600 shadow" : "hover:shadow-sm")}>
            <img src={PHASES[s.phase].photo} alt="" className="w-full aspect-[4/3] object-cover" />
            <div className="p-2">
              <div className="text-xs text-gray-400">Обробка {i + 1}{s.optional ? " · за бажанням" : ""}</div>
              <div className="text-sm font-semibold text-gray-900 leading-tight">{PHASES[s.phase].name}</div>
              <div className="text-xs text-gray-500 mt-0.5">{s.window.label}</div>
            </div>
          </button>
        ))}
      </div>

      {/* Обрана фаза */}
      <div className="bg-white rounded-xl border p-5 space-y-4">
        <div>
          <h2 className="text-xl font-bold text-gray-900">{PHASES[step.phase].name}</h2>
          <p className="text-sm text-gray-500">{step.window.label} · орієнтовно для Чернігівщини</p>
        </div>
        <p className="text-sm"><span className="font-medium text-gray-700">Проти чого:</span> {step.against}</p>
        {step.note && <p className="text-sm text-amber-800 bg-amber-50 rounded-lg px-3 py-2">{step.note}</p>}

        <div className="divide-y border rounded-lg">
          {(planStep?.preps || []).map((p) => {
            const prep = PREPS[p.prep];
            const item = catalog[p.prep];
            return (
              <div key={p.prep} className="p-3 flex flex-wrap items-center gap-3 text-sm">
                {item?.imageUrl && <img src={item.imageUrl} alt="" className="h-12 w-9 object-cover rounded" />}
                <div className="flex-1 min-w-[12rem]">
                  <div className="font-medium text-gray-900">{prep.name} <span className="text-gray-400 font-normal">· {prep.pack} · {prep.kind}</span></div>
                  <div className="text-gray-500">Розвести: {prep.dilution}</div>
                </div>
                <div className="text-right">
                  <div className="text-gray-700">{p.liters} л → <strong>{p.packs}</strong> {p.prep === "bordeaux" ? (p.packs === 1 ? "набір" : "набори") : "пак."}</div>
                  {item && <div className="text-gray-500">{formatPrice(item.price * p.packs)}</div>}
                </div>
              </div>
            );
          })}
          {(planStep?.skipped || []).map((s) => (
            <div key={s.prep} className="p-3 text-sm text-gray-400">{PREPS[s.prep].name} — {s.reason}, не пропонуємо</div>
          ))}
        </div>

        {planStep && planStep.preps.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm text-gray-600">Разом для {count} {c.isBush ? "кущ." : "дер."}: <strong>{planStep.liters} л</strong> розчину · <strong>{formatPrice(stepSum)}</strong></div>
            <Button onClick={buyStep} className="gap-2"><ShoppingCart className="h-4 w-4" /> Купити цей обробіток</Button>
          </div>
        )}
        {step.group === "all" && (
          <p className="text-xs text-gray-500">Бордоська — одна на весь сад: якщо у вас кілька культур, порахуйте все разом у підборі захисту.</p>
        )}

        {/* Місце для відео Анатолія: поки фото + його слова */}
        <div className="rounded-xl bg-green-50 border border-green-100 p-4 flex flex-col sm:flex-row gap-4">
          <img src={PHASES[step.phase].photo} alt="" className="w-full sm:w-48 h-32 object-cover rounded-lg" />
          <div className="space-y-2 text-sm">
            <div className="font-semibold text-green-900">Анатолій про цю обробку</div>
            {quotes.length === 0 && <p className="text-gray-600">Відео до цієї фази з&apos;явиться пізніше.</p>}
            {quotes.map((q) => (
              <p key={`${q.videoId}-${q.t}`} className="text-gray-700">
                «{q.text}»{" "}
                <a href={youtubeUrl(q)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-green-700 hover:underline whitespace-nowrap">
                  <PlayCircle className="h-4 w-4" /> Дивитися відео
                </a>
              </p>
            ))}
          </div>
        </div>

        <div className="text-sm">
          <div className="flex items-center gap-1.5 font-medium text-gray-700 mb-1"><ShieldAlert className="h-4 w-4 text-amber-600" /> Пам&apos;ятка</div>
          <ul className="list-disc pl-5 text-gray-600 space-y-0.5">
            {SAFETY_MEMO.map((m) => <li key={m.text}>{m.text}</li>)}
          </ul>
        </div>
      </div>
    </div>
  );
}
