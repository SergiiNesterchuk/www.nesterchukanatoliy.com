import type { Metadata } from "next";

// Службова сторінка перевірки статусу замовлення — не для пошуку
export const metadata: Metadata = {
  title: "Статус замовлення",
  robots: { index: false, follow: false },
};

export default function OrderStatusLayout({ children }: { children: React.ReactNode }) {
  return children;
}
