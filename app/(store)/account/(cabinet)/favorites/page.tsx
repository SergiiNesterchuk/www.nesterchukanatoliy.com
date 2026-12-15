import { redirect } from "next/navigation";
import Link from "next/link";
import { Heart, Bell } from "lucide-react";
import { prisma } from "@/shared/db";
import { getAccountUser } from "@/shared/account";
import { PriceDisplay } from "@/components/catalog/PriceDisplay";
import { StockBadge } from "@/components/catalog/StockBadge";
import { AddToCartButton } from "@/components/cart/AddToCartButton";
import { FavoriteButton } from "@/components/account/FavoriteButton";
import { CancelStockSubscription } from "@/components/account/CancelStockSubscription";

export const dynamic = "force-dynamic";

export default async function FavoritesPage() {
  const user = await getAccountUser();
  if (!user) redirect("/account/login");

  const productSelect = {
    id: true, slug: true, name: true, sku: true, price: true, compareAtPrice: true,
    stockStatus: true, quantity: true, isActive: true,
    images: { orderBy: { sortOrder: "asc" as const }, take: 1, select: { url: true } },
  };

  const [favorites, subscriptions] = await Promise.all([
    prisma.favorite.findMany({
      where: { userId: user.id, product: { isActive: true } },
      include: { product: { select: productSelect } },
      orderBy: { createdAt: "desc" },
    }),
    prisma.stockSubscription.findMany({
      where: { notifiedAt: null, OR: [{ userId: user.id }, { email: user.email.toLowerCase() }], product: { isActive: true } },
      include: { product: { select: { name: true, slug: true, stockStatus: true } } },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  return (
    <div>
      <h1 className="text-2xl font-bold text-gray-900 mb-5">Обране</h1>

      {favorites.length === 0 ? (
        <div className="text-center py-12 bg-white rounded-xl border">
          <Heart className="mx-auto h-10 w-10 text-gray-300 mb-3" />
          <p className="text-gray-500 text-sm mb-3">Тут з&apos;являться товари, які ви позначите сердечком на сторінці товару.</p>
          <Link href="/katalog/" className="text-green-600 hover:underline text-sm">Перейти до каталогу</Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {favorites.map(({ product }) => (
            <div key={product.id} className="bg-white rounded-xl border p-3 flex gap-3">
              <Link href={`/${product.slug}/`} className="flex-shrink-0">
                {product.images[0]
                  ? <img src={product.images[0].url} alt={product.name} className={`h-24 w-20 rounded-lg object-cover bg-gray-50 ${product.stockStatus !== "in_stock" ? "grayscale opacity-60" : ""}`} />
                  : <div className="h-24 w-20 rounded-lg bg-gray-50" />}
              </Link>
              <div className="flex-1 min-w-0 flex flex-col gap-1.5">
                <div className="flex items-start justify-between gap-2">
                  <Link href={`/${product.slug}/`} className="text-sm font-medium text-gray-900 hover:text-green-700 line-clamp-2">{product.name}</Link>
                  <FavoriteButton productId={product.id} initialFavorite compact />
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <PriceDisplay price={product.price} compareAtPrice={product.compareAtPrice} size="sm" />
                  <StockBadge stockStatus={product.stockStatus} quantity={product.quantity} />
                </div>
                <div className="mt-auto">
                  <AddToCartButton product={{ ...product, coverImage: product.images[0]?.url ?? null }} size="sm" />
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {subscriptions.length > 0 && (
        <div className="mt-8">
          <h2 className="font-semibold text-gray-900 mb-3 flex items-center gap-2"><Bell className="h-4 w-4" /> Чекаю на наявність</h2>
          <div className="bg-white rounded-xl border divide-y">
            {subscriptions.map((s) => (
              <div key={s.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                <div className="min-w-0">
                  <Link href={`/${s.product.slug}/`} className="hover:text-green-700">{s.product.name}</Link>
                  <div className="text-xs text-gray-400">Лист прийде на {s.email}</div>
                </div>
                <CancelStockSubscription id={s.id} />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
