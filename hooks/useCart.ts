"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { CartItem } from "@/entities/cart";

interface CartStore {
  items: CartItem[];
  isOpen: boolean;
  openCart: () => void;
  closeCart: () => void;
  addItem: (item: Omit<CartItem, "quantity">, quantity?: number) => void;
  removeItem: (productId: string) => void;
  updateQuantity: (productId: string, quantity: number) => void;
  clearCart: () => void;
  /** Оновити наявність і залишки з сервера (/api/cart/validate). */
  syncStock: (rows: Array<{ productId: string; available: boolean; stockAvailable: number | null; quantity: number; quantityAdjusted: boolean }>) => void;
  unavailableItems: () => CartItem[];
  totalItems: () => number;
  totalPrice: () => number;
}

export const useCartStore = create<CartStore>()(
  persist(
    (set, get) => ({
      items: [],
      isOpen: false,
      openCart: () => set({ isOpen: true }),
      closeCart: () => set({ isOpen: false }),
      addItem: (item, quantity = 1) => {
        const { items } = get();
        const existing = items.find((i) => i.productId === item.productId);

        if (existing) {
          const newQty = existing.quantity + quantity;
          const maxQty = item.maxQuantity ?? 99;
          set({
            items: items.map((i) =>
              i.productId === item.productId
                ? { ...i, quantity: Math.min(newQty, maxQty) }
                : i
            ),
            isOpen: true,
          });
        } else {
          set({
            items: [...items, { ...item, quantity }],
            isOpen: true,
          });
        }
      },
      removeItem: (productId) => {
        set({ items: get().items.filter((i) => i.productId !== productId) });
      },
      updateQuantity: (productId, quantity) => {
        if (quantity <= 0) {
          get().removeItem(productId);
          return;
        }
        set({
          items: get().items.map((i) =>
            i.productId === productId ? { ...i, quantity } : i
          ),
        });
      },
      clearCart: () => set({ items: [], isOpen: false }),
      syncStock: (rows) => {
        const byId = new Map(rows.map((r) => [r.productId, r]));
        set({
          items: get().items.map((i) => {
            const row = byId.get(i.productId);
            if (!row) return i;
            return {
              ...i,
              stockStatus: row.available ? "in_stock" : "out_of_stock",
              maxQuantity: row.stockAvailable,
              quantity: row.quantityAdjusted && row.quantity > 0 ? row.quantity : i.quantity,
            };
          }),
        });
      },
      unavailableItems: () => get().items.filter((i) => i.stockStatus !== "in_stock"),
      totalItems: () => get().items.reduce((sum, i) => sum + i.quantity, 0),
      totalPrice: () =>
        get().items.reduce((sum, i) => sum + i.price * i.quantity, 0),
    }),
    {
      name: "cart-storage",
      partialize: (state) => ({ items: state.items }),
    }
  )
);
