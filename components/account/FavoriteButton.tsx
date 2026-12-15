"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Heart } from "lucide-react";
import { cn } from "@/shared/cn";

/**
 * Сердечко «В обране». Без входу веде на сторінку входу й повертає назад до товару.
 * initialFavorite — стан уже відомий (сторінка «Обране»), тоді без запиту.
 */
export function FavoriteButton({ productId, initialFavorite, compact = false }: { productId: string; initialFavorite?: boolean; compact?: boolean }) {
  const router = useRouter();
  const [isFavorite, setIsFavorite] = useState(!!initialFavorite);
  const [loggedIn, setLoggedIn] = useState<boolean | null>(initialFavorite === undefined ? null : true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (initialFavorite !== undefined) return;
    fetch(`/api/account/favorites?productId=${encodeURIComponent(productId)}`)
      .then((r) => r.json())
      .then((d) => {
        if (!d.success) return;
        setLoggedIn(d.data.loggedIn);
        setIsFavorite(d.data.isFavorite);
      })
      .catch(() => {});
  }, [productId, initialFavorite]);

  const goToLogin = () => {
    const back = window.location.pathname + window.location.search;
    window.location.href = `/account/login?callbackUrl=${encodeURIComponent(back)}`;
  };

  const toggle = async () => {
    if (loggedIn === false) return goToLogin();
    setBusy(true);
    const next = !isFavorite;
    setIsFavorite(next);
    try {
      const res = await fetch("/api/account/favorites", {
        method: next ? "POST" : "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId }),
      });
      const data = await res.json();
      // Стан входу ще не встиг завантажитись, а покупець не увійшов
      if (res.status === 401) return goToLogin();
      if (!data.success) setIsFavorite(!next);
      else if (initialFavorite !== undefined) router.refresh();
    } catch {
      setIsFavorite(!next);
    } finally {
      setBusy(false);
    }
  };

  const label = isFavorite ? "Прибрати з обраного" : "Додати в обране";
  return (
    <button
      type="button"
      onClick={toggle}
      disabled={busy}
      aria-label={label}
      aria-pressed={isFavorite}
      title={label}
      className={cn(
        "inline-flex items-center gap-1.5 transition-colors disabled:opacity-60",
        compact ? "p-1 text-gray-400 hover:text-red-500" : "text-sm text-gray-600 hover:text-red-500"
      )}
    >
      <Heart className={cn(compact ? "h-5 w-5" : "h-5 w-5", isFavorite && "fill-red-500 text-red-500")} />
      {!compact && <span>{isFavorite ? "В обраному" : "В обране"}</span>}
    </button>
  );
}
