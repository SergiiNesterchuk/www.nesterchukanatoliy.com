import { redirect } from "next/navigation";
import { getAdminSession } from "@/shared/admin-auth";
import { LoginForm } from "./LoginForm";

export const dynamic = "force-dynamic";

export default async function AdminLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ expired?: string }>;
}) {
  // Уже залогінений (сесія дійсна і акаунт існує) — одразу в адмінку
  const session = await getAdminSession();
  if (session) redirect(session.role === "manager" ? "/admin/orders" : "/admin");

  const { expired } = await searchParams;
  return <LoginForm expired={expired === "1"} />;
}
