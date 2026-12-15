"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "next-auth/react";
import { Package, User, MapPin, Heart, LogOut, Sprout } from "lucide-react";
import { cn } from "@/shared/cn";

export const ACCOUNT_LINKS = [
  { href: "/account/orders", label: "Мої замовлення", icon: Package },
  { href: "/account/profile", label: "Профіль", icon: User },
  { href: "/account/addresses", label: "Адреси доставки", icon: MapPin },
  { href: "/account/favorites", label: "Обране", icon: Heart },
  { href: "/account/garden", label: "Мій сад", icon: Sprout },
];

export function AccountNav() {
  const pathname = usePathname();
  return (
    <nav className="flex md:flex-col gap-1 overflow-x-auto -mx-4 px-4 md:mx-0 md:px-0 pb-1 md:pb-0">
      {ACCOUNT_LINKS.map(({ href, label, icon: Icon }) => {
        const active = pathname === href || pathname.startsWith(`${href}/`);
        return (
          <Link
            key={href}
            href={href}
            className={cn(
              "flex items-center gap-2 px-3 py-2 rounded-lg text-sm whitespace-nowrap transition-colors",
              active ? "bg-green-50 text-green-700 font-medium" : "text-gray-600 hover:bg-gray-50"
            )}
          >
            <Icon className="h-4 w-4 flex-shrink-0" /> {label}
          </Link>
        );
      })}
      <button
        type="button"
        onClick={() => signOut({ callbackUrl: "/" })}
        className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm whitespace-nowrap text-gray-400 hover:bg-gray-50 hover:text-gray-600"
      >
        <LogOut className="h-4 w-4 flex-shrink-0" /> Вийти
      </button>
    </nav>
  );
}
