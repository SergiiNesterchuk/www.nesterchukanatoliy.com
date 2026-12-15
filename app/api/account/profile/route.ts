import { NextRequest } from "next/server";
import { prisma } from "@/shared/db";
import { successResponse } from "@/shared/api-response";
import { accountErrorResponse, requireAccountUser } from "@/shared/account";
import { splitFullName } from "@/shared/account-rules";
import { profileSchema } from "@/validators/account.schema";
import { UnauthorizedError } from "@/shared/errors";

export const dynamic = "force-dynamic";

/** Профіль і збережені адреси — для кабінету та підстановки у форму оформлення. */
export async function GET() {
  try {
    const { id } = await requireAccountUser();
    const user = await prisma.user.findUnique({
      where: { id },
      select: {
        email: true, name: true, firstName: true, lastName: true, phone: true,
        addresses: { orderBy: [{ isDefault: "desc" }, { updatedAt: "desc" }] },
      },
    });
    if (!user) throw new UnauthorizedError();

    // Ім'я з Google, поки покупець не заповнив профіль
    const fromGoogle = splitFullName(user.name || "");
    return successResponse({
      email: user.email,
      firstName: user.firstName ?? fromGoogle.firstName,
      lastName: user.lastName ?? fromGoogle.lastName,
      phone: user.phone,
      addresses: user.addresses,
    });
  } catch (error) {
    return accountErrorResponse(error);
  }
}

export async function PUT(request: NextRequest) {
  try {
    const { id } = await requireAccountUser();
    const data = profileSchema.parse(await request.json());
    const user = await prisma.user.update({
      where: { id },
      data: { firstName: data.firstName, lastName: data.lastName, phone: data.phone || null },
      select: { firstName: true, lastName: true, phone: true },
    });
    return successResponse(user);
  } catch (error) {
    return accountErrorResponse(error);
  }
}
