"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { signOut } from "next-auth/react";
import { LogOut } from "lucide-react";
import { ACCOUNT_LINKS } from "@/components/account/AccountNav";

const userIcon = (
  <svg className="h-5 w-5 sm:h-6 sm:w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" />
  </svg>
);

/** Іконка кабінету в шапці: без входу — на сторінку входу, після входу — ім'я і меню. */
export function AccountMenu({ name }: { name: string | null }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onClick); document.removeEventListener("keydown", onKey); };
  }, [open]);

  if (!name) {
    return (
      <Link href="/account/login" className="p-2 text-gray-700 hover:text-green-600 transition-colors" aria-label="Увійти в особистий кабінет" title="Увійти">
        {userIcon}
      </Link>
    );
  }

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Особистий кабінет"
        className="flex items-center gap-1.5 p-2 text-green-700 hover:text-green-800 transition-colors"
      >
        <span className="relative">
          {userIcon}
          <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-green-500 ring-2 ring-white" />
        </span>
        <span className="hidden sm:inline text-sm font-medium max-w-[8rem] truncate">{name}</span>
      </button>
      {open && (
        <div role="menu" className="absolute right-0 mt-1 w-52 bg-white border rounded-xl shadow-lg py-1 z-40">
          <div className="px-3 py-2 text-xs text-gray-400 border-b">Ви увійшли як {name}</div>
          {ACCOUNT_LINKS.map(({ href, label, icon: Icon }) => (
            <Link key={href} href={href} role="menuitem" onClick={() => setOpen(false)} className="flex items-center gap-2 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50">
              <Icon className="h-4 w-4 text-gray-400" /> {label}
            </Link>
          ))}
          <button type="button" role="menuitem" onClick={() => signOut({ callbackUrl: "/" })} className="w-full flex items-center gap-2 px-3 py-2 text-sm text-gray-500 hover:bg-gray-50 border-t">
            <LogOut className="h-4 w-4" /> Вийти
          </button>
        </div>
      )}
    </div>
  );
}
