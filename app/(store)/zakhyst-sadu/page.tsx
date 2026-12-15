import type { Metadata } from "next";
import Link from "next/link";
import { Sprout, ListChecks, ShoppingCart, PlayCircle } from "lucide-react";
import { CULTURES } from "@/shared/garden/data";
import { PHASE_QUOTES, youtubeUrl } from "@/shared/garden/anatoliy";

export const metadata: Metadata = {
  title: "Захист саду — план обробок на сезон",
  description: "Оберіть, що росте у вашому саду, і отримайте план обробок на сезон: фази, препарати, скільки розвести і скільки пакетиків купити.",
};

export const dynamic = "force-dynamic";

export default function GardenProtectionPage() {
  const quote = PHASE_QUOTES.sleeping_bud[0];
  return (
    <div className="max-w-6xl mx-auto px-4 py-8 space-y-10">
      <section className="rounded-2xl bg-gradient-to-br from-green-600 to-green-700 text-white p-6 md:p-10">
        <h1 className="text-3xl md:text-4xl font-bold">Захист саду</h1>
        <p className="mt-3 max-w-2xl text-green-50 text-lg">
          Оберіть, що росте у вашому саду, — і отримайте план обробок на сезон: коли обприскувати, чим, скільки розвести і скільки пакетиків купити.
        </p>
        <Link href="/zakhyst-sadu/pidbir" className="mt-6 inline-flex items-center gap-2 rounded-xl bg-white text-green-800 font-semibold px-6 py-3 hover:bg-green-50">
          <ListChecks className="h-5 w-5" /> Підібрати захист для мого саду
        </Link>
      </section>

      <section>
        <h2 className="text-xl font-bold text-gray-900 mb-4">Що росте у вашому саду?</h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {CULTURES.map((c) => (
            <Link key={c.key} href={`/zakhyst-sadu/${c.slug}`}
              className="group rounded-xl border bg-white p-4 text-center hover:border-green-500 hover:shadow-md transition">
              <div className="text-5xl leading-none" aria-hidden>{c.emoji}</div>
              <div className="mt-2 font-semibold text-gray-900 group-hover:text-green-700">{c.name}</div>
              <div className="text-xs text-gray-500">{c.isBush ? "кущі" : c.group === "pome" ? "зерняткові" : "кісточкові"}</div>
            </Link>
          ))}
        </div>
      </section>

      <section className="grid md:grid-cols-3 gap-4">
        {[
          { Icon: Sprout, title: "Оберіть культури", text: "Скільки дерев і кущів, якого розміру." },
          { Icon: ListChecks, title: "Отримайте план", text: "Фази з датами, препарати, літри розчину й пакетики." },
          { Icon: ShoppingCart, title: "Купіть однією кнопкою", text: "Весь сезон або лише найближчу обробку." },
        ].map(({ Icon, title, text }) => (
          <div key={title} className="rounded-xl border bg-white p-5">
            <Icon className="h-6 w-6 text-green-600" />
            <div className="mt-2 font-semibold">{title}</div>
            <div className="text-sm text-gray-500">{text}</div>
          </div>
        ))}
      </section>

      <section className="rounded-xl bg-green-50 border border-green-100 p-5 text-sm">
        <div className="font-semibold text-green-900 mb-1">Анатолій Нестерчук</div>
        <p className="text-gray-700">«{quote.text}»{" "}
          <a href={youtubeUrl(quote)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-green-700 hover:underline whitespace-nowrap">
            <PlayCircle className="h-4 w-4" /> Дивитися відео
          </a>
        </p>
        <p className="mt-2 text-xs text-gray-500">Препарати — Syngenta, у заводських пакетиках. Дати орієнтовні для Чернігівщини. Розводьте строго за етикеткою.</p>
      </section>
    </div>
  );
}
