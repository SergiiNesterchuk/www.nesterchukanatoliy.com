import { redirect } from "next/navigation";
import { getAccountUser } from "@/shared/account";
import { AccountNav } from "@/components/account/AccountNav";

export const dynamic = "force-dynamic";

export default async function CabinetLayout({ children }: { children: React.ReactNode }) {
  const user = await getAccountUser();
  if (!user) redirect("/account/login");

  return (
    <div className="max-w-5xl mx-auto px-4 py-6 md:py-8">
      <div className="flex flex-col md:flex-row gap-6">
        <aside className="md:w-56 flex-shrink-0">
          <div className="text-xs text-gray-400 mb-2 truncate" title={user.email}>{user.email}</div>
          <AccountNav />
        </aside>
        <div className="flex-1 min-w-0">{children}</div>
      </div>
    </div>
  );
}
