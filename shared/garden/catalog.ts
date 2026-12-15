/**
 * Препарати «Захисту саду» в каталозі сайту: ціна й наявність беруться з товару за артикулом.
 * Немає товару або немає в наявності — препарат не пропонуємо.
 */
import { prisma } from "@/shared/db";
import { isOrderable } from "@/shared/stock-rules";
import { PREPS, type PrepKey } from "./data";

import type { CatalogPrep, PrepCatalog } from "./catalog-types";
import { setSku, type GardenCatalog } from "./bundle";
export type { CatalogPrep, PrepCatalog } from "./catalog-types";

type ProductRow = { id: string; slug: string; name: string; sku: string; price: number; stockStatus: string; quantity: number | null; isActive: boolean; images: Array<{ url: string }> };

function toCatalogItem(p: ProductRow): CatalogPrep {
  return { productId: p.id, productSlug: p.slug, name: p.name, sku: p.sku, price: p.price, imageUrl: p.images[0]?.url ?? null, stockStatus: p.stockStatus, maxQuantity: p.quantity };
}

const PRODUCT_SELECT = {
  id: true, slug: true, name: true, sku: true, price: true, stockStatus: true, quantity: true, isActive: true,
  images: { orderBy: { sortOrder: "asc" as const }, take: 1, select: { url: true } },
};

export async function getPrepCatalog(): Promise<PrepCatalog> {
  const preps = Object.values(PREPS);
  const products = await prisma.product.findMany({ where: { sku: { in: preps.map((p) => p.sku) } }, select: PRODUCT_SELECT }).catch(() => []);
  const bySku = new Map(products.map((p) => [p.sku, p]));
  const catalog: PrepCatalog = {};
  for (const prep of preps) {
    const p = bySku.get(prep.sku);
    if (!p || !isOrderable(p)) continue;
    catalog[prep.key] = toCatalogItem(p);
  }
  return catalog;
}

/** Наявність для buildPlan: препарат без товару в наявності — false. */
export function availability(catalog: PrepCatalog): Partial<Record<PrepKey, boolean>> {
  return Object.fromEntries(Object.keys(PREPS).map((k) => [k, !!catalog[k as PrepKey]]));
}

/** Категорія готових наборів «до 5 / до 15 дерев» для культури (поки є лише тестові для яблуні). */
const READY_SET_CATEGORY: Partial<Record<string, string>> = { apple: "test-nabory-yablunia" };

export async function getReadySets(culture: string) {
  const slug = READY_SET_CATEGORY[culture];
  if (!slug) return [];
  return prisma.product.findMany({
    where: { isActive: true, category: { slug } },
    orderBy: { sortOrder: "asc" },
    select: { id: true, slug: true, name: true, price: true, stockStatus: true, images: { orderBy: { sortOrder: "asc" }, take: 1, select: { url: true } } },
  }).catch(() => []);
}

/** Препарати + готові набори (для конструктора й розрахунку знижки на сервері). */
export async function getGardenCatalog(): Promise<GardenCatalog> {
  const setSkus = (["1", "2", "3", "4", "5", "SEZON"] as const).flatMap((c) => [setSku(c, 5), setSku(c, 15)]);
  const [preps, setRows] = await Promise.all([
    getPrepCatalog(),
    prisma.product.findMany({ where: { sku: { in: setSkus } }, select: PRODUCT_SELECT }).catch(() => []),
  ]);
  // Лише набори, які можна купити (тестові «під замовлення» — ні, тоді план бере пакетики)
  const sets: Record<string, CatalogPrep> = {};
  for (const p of setRows) if (isOrderable(p)) sets[p.sku] = toCatalogItem(p);
  return { preps, sets };
}
