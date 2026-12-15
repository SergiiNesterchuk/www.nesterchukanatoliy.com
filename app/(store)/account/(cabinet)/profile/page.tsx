import { redirect } from "next/navigation";
import { prisma } from "@/shared/db";
import { getAccountUser } from "@/shared/account";
import { splitFullName } from "@/shared/account-rules";
import { ProfileForm } from "@/components/account/ProfileForm";
import { DeleteAccount } from "@/components/account/DeleteAccount";

export const dynamic = "force-dynamic";

export default async function ProfilePage() {
  const account = await getAccountUser();
  if (!account) redirect("/account/login");
  const user = await prisma.user.findUnique({
    where: { id: account.id },
    select: { email: true, name: true, firstName: true, lastName: true, phone: true },
  });
  if (!user) redirect("/account/login");

  const fromGoogle = splitFullName(user.name || "");

  return (
    <div className="max-w-xl space-y-6">
      <h1 className="text-2xl font-bold text-gray-900">Профіль</h1>
      <ProfileForm
        email={user.email}
        initial={{
          firstName: user.firstName ?? fromGoogle.firstName,
          lastName: user.lastName ?? fromGoogle.lastName,
          phone: user.phone || "",
        }}
      />
      <DeleteAccount />
    </div>
  );
}
