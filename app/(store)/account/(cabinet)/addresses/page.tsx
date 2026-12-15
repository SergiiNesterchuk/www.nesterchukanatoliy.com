import { redirect } from "next/navigation";
import { prisma } from "@/shared/db";
import { getAccountUser } from "@/shared/account";
import { splitFullName } from "@/shared/account-rules";
import { AddressService, MAX_ADDRESSES } from "@/services/AddressService";
import { AddressBook } from "@/components/account/AddressBook";

export const dynamic = "force-dynamic";

export default async function AddressesPage() {
  const account = await getAccountUser();
  if (!account) redirect("/account/login");

  const [user, addresses] = await Promise.all([
    prisma.user.findUnique({ where: { id: account.id }, select: { name: true, firstName: true, lastName: true, phone: true } }),
    AddressService.listWithCheck(account.id),
  ]);
  const fromGoogle = splitFullName(user?.name || "");

  return (
    <div className="max-w-2xl">
      <h1 className="text-2xl font-bold text-gray-900 mb-1">Адреси доставки</h1>
      <p className="text-sm text-gray-500 mb-5">Основна адреса автоматично підставляється при оформленні замовлення.</p>
      <AddressBook
        addresses={addresses}
        maxAddresses={MAX_ADDRESSES}
        defaults={{
          firstName: user?.firstName ?? fromGoogle.firstName,
          lastName: user?.lastName ?? fromGoogle.lastName,
          phone: user?.phone || "",
        }}
      />
    </div>
  );
}
