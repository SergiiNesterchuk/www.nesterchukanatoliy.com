/**
 * Чи можна замовити товар зараз. Одне правило для кошика, оформлення і сервера.
 */
export function isOrderable(product: { isActive: boolean; stockStatus: string; quantity: number | null } | null | undefined): boolean {
  if (!product || !product.isActive) return false;
  if (product.stockStatus !== "in_stock") return false;
  return product.quantity === null || product.quantity > 0;
}

/** Текст для покупця про товар, якого немає в наявності. */
export function unavailableMessage(name: string | null | undefined): string {
  return name ? `«${name}» — немає в наявності. Приберіть товар з кошика.` : "Одного з товарів у кошику більше немає в продажу. Приберіть його з кошика.";
}
