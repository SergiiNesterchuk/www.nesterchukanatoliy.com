import type { PrepKey } from "./data";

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
