import Link from "next/link";
import { redirect } from "next/navigation";
import { Sprout } from "lucide-react";
import { getAccountUser } from "@/shared/account";
import { GardenService } from "@/services/GardenService";
import { cultureByKey, SIZE_LABELS, type TreeSize } from "@/shared/garden/data";
import type { PlantRow } from "@/shared/garden/plan";

export const dynamic = "force-dynamic";

/** «Мій сад»: збережений план сезону. Календар обробок — наступний етап. */
export default async function MyGardenPage() {
  const user = await getAccountUser();
  if (!user) redirect("/account/login");
  const plan = await GardenService.latestForUser(user.id, user.email);
  const plants = (plan?.plants as unknown as PlantRow[] | undefined) || [];

  return (
    <div className="max-w-2xl space-y-4">
      <h1 className="text-2xl font-bold text-gray-900">Мій сад</h1>
      {!plan || plants.length === 0 ? (
        <div className="text-center py-12 bg-white rounded-xl border">
          <Sprout className="mx-auto h-10 w-10 text-gray-300 mb-3" />
          <p className="text-gray-500 text-sm mb-3">Плану обробок ще немає. Підберіть захист — і план збережеться тут.</p>
          <Link href="/zakhyst-sadu/pidbir" className="text-green-700 hover:underline text-sm">Підібрати захист для мого саду</Link>
        </div>
      ) : (
        <div className="bg-white rounded-xl border p-5 space-y-3">
          <div className="text-sm text-gray-500">План на сезон {plan.season} · оновлено {plan.updatedAt.toLocaleDateString("uk-UA")}</div>
          <ul className="text-sm text-gray-800 space-y-1">
            {plants.map((p, i) => {
              const c = cultureByKey(p.culture);
              return <li key={i}>{c.emoji} {c.name}: {p.count} {c.isBush ? "кущ." : `дер., ${SIZE_LABELS[(p.size || "medium") as TreeSize].title.toLowerCase()}`}</li>;
            })}
          </ul>
          <div className="text-sm text-gray-500">Обробка перед збором (Світч): {plan.includePreHarvest ? "так" : "ні"}</div>
          <Link href="/zakhyst-sadu/pidbir" className="inline-block text-green-700 hover:underline text-sm">Відкрити план і докупити препарати →</Link>
          <p className="text-xs text-gray-400">Календар сезону з відмітками «Обробив» з&apos;явиться тут на наступному етапі.</p>
        </div>
      )}
    </div>
  );
}
