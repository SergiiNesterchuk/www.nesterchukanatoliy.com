import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { getGardenCatalog } from "@/shared/garden/catalog";
import { Planner } from "@/components/garden/Planner";

export const metadata: Metadata = { title: "Підібрати захист для мого саду", robots: { index: false, follow: true } };
export const dynamic = "force-dynamic";

export default async function GardenPlannerPage() {
  const catalog = await getGardenCatalog();
  return (
    <div className="max-w-4xl mx-auto px-4 py-6 space-y-4">
      <Link href="/zakhyst-sadu" className="text-sm text-gray-500 hover:text-gray-700 inline-flex items-center gap-1">
        <ArrowLeft className="h-4 w-4" /> Захист саду
      </Link>
      <h1 className="text-2xl md:text-3xl font-bold text-gray-900">Підібрати захист для мого саду</h1>
      <Suspense fallback={null}>
        <Planner catalog={catalog} />
      </Suspense>
    </div>
  );
}
