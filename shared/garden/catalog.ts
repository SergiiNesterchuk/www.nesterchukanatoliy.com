/**
 * Препарати «Захисту саду» в каталозі сайту: ціна й наявність беруться з товару за артикулом.
 * Немає товару або немає в наявності — препарат не пропонуємо.
 */
import { prisma } from "@/shared/db";
import { isOrderable } from "@/shared/stock-rules";
import { PREPS, type PrepKey } from "./data";

/** Дані товару, достатні, щоб покласти його в кошик (useCartStore.addItem). */
export interface CatalogPrep {
  productId: string;
  productSlug: string;
  name: string;
  sku: string;
  price: number; // копійки
  imageUrl: string | null;
  stockStatus: string;
  maxQuantity: number | null;
}

export type PrepCatalog = Partial<Record<PrepKey, CatalogPrep>>;

export async function getPrepCatalog(): Promise<PrepCatalog> {
  const preps = Object.values(PREPS);
  const products = await prisma.product.findMany({
    where: { sku: { in: preps.map((p) => p.sku) } },
    select: {
      id: true, slug: true, name: true, sku: true, price: true, stockStatus: true, quantity: true, isActive: true,
      images: { orderBy: { sortOrder: "asc" }, take: 1, select: { url: true } },
    },
  }).catch(() => []);
  const bySku = new Map(products.map((p) => [p.sku, p]));
  const catalog: PrepCatalog = {};
  for (const prep of preps) {
    const p = bySku.get(prep.sku);
    if (!p || !isOrderable(p)) continue;
    catalog[prep.key] = {
      productId: p.id, productSlug: p.slug, name: p.name, sku: p.sku, price: p.price,
      imageUrl: p.images[0]?.url ?? null, stockStatus: p.stockStatus, maxQuantity: p.quantity,
    };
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
