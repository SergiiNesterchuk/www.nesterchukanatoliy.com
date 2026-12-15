import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ListChecks } from "lucide-react";
import { cultureBySlug } from "@/shared/garden/data";
import { getPrepCatalog, getReadySets } from "@/shared/garden/catalog";
import { CulturePhases } from "@/components/garden/CulturePhases";
import { formatPrice } from "@/shared/money";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ culture: string }> }): Promise<Metadata> {
  const c = cultureBySlug((await params).culture);
  return c ? { title: `Захист саду: ${c.name} — обробки на сезон` } : {};
}

export default async function CulturePage({ params }: { params: Promise<{ culture: string }> }) {
  const c = cultureBySlug((await params).culture);
  if (!c) notFound();
  const [catalog, sets] = await Promise.all([getPrepCatalog(), getReadySets(c.key)]);

  return (
    <div className="max-w-5xl mx-auto px-4 py-6 space-y-6">
      <Link href="/zakhyst-sadu" className="text-sm text-gray-500 hover:text-gray-700 inline-flex items-center gap-1">
        <ArrowLeft className="h-4 w-4" /> Захист саду
      </Link>
      <div className="flex items-center gap-3">
        <span className="text-5xl leading-none" aria-hidden>{c.emoji}</span>
        <div>
          <h1 className="text-2xl md:text-3xl font-bold text-gray-900">{c.name}: обробки на сезон</h1>
          <p className="text-gray-500 text-sm">Оберіть фазу — побачите, проти чого обробка, чим і скільки розвести.</p>
        </div>
      </div>

      <CulturePhases culture={c.key} catalog={catalog} />

      <section>
        <h2 className="text-lg font-bold text-gray-900 mb-3">Готові набори «до 5» і «до 15 дерев»</h2>
        {sets.length === 0 ? (
          <p className="text-sm text-gray-500 bg-white border rounded-xl p-4">Готові набори для цієї культури з&apos;являться пізніше. Поки що — підберіть захист під свій сад.</p>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            {sets.map((p) => (
              <Link key={p.id} href={`/${p.slug}/`} className="rounded-xl border bg-white overflow-hidden hover:shadow-md transition">
                {p.images[0] && <img src={p.images[0].url} alt="" className="w-full aspect-[3/4] object-cover" />}
                <div className="p-3">
                  <div className="text-sm text-gray-900 line-clamp-2">{p.name}</div>
                  <div className="font-semibold mt-1">{formatPrice(p.price)}</div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>

      <Link href={`/zakhyst-sadu/pidbir?culture=${c.slug}`} className="flex items-center justify-center gap-2 rounded-xl bg-green-600 text-white font-semibold px-6 py-4 hover:bg-green-700">
        <ListChecks className="h-5 w-5" /> Підібрати захист для мого саду
      </Link>
    </div>
  );
}
