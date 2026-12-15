import Link from "next/link";

export const metadata = { title: "Підібрати захист для мого саду" };

/** Конструктор сезону — етап 2 (після погодження етапу 1). */
export default function GardenPlannerPage() {
  return (
    <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-4">
      <h1 className="text-2xl font-bold text-gray-900">Підбір захисту для вашого саду</h1>
      <p className="text-gray-500">Конструктор сезону — наступний етап, з&apos;явиться тут після погодження сторінок культур.</p>
      <Link href="/zakhyst-sadu" className="text-green-700 hover:underline">← До розділу «Захист саду»</Link>
    </div>
  );
}
