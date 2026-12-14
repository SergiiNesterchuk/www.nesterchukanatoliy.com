import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/shared/db";
import { adminGuard, getAdminSession } from "@/shared/admin-auth";
import { successResponse, errorResponse } from "@/shared/api-response";
import { NotFoundError, ValidationError } from "@/shared/errors";
import { hashPassword, MIN_PASSWORD_LENGTH } from "@/shared/password";

const updatePasswordSchema = z.object({
  password: z.string().min(MIN_PASSWORD_LENGTH, `Пароль — щонайменше ${MIN_PASSWORD_LENGTH} символів`).max(200),
});

// PUT: задати новий пароль користувачу
export const PUT = adminGuard(async (
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) => {
  try {
    const { id } = await params;
    const { password } = updatePasswordSchema.parse(await req.json());
    const user = await prisma.adminUser.findUnique({ where: { id } });
    if (!user) throw new NotFoundError("AdminUser", id);
    await prisma.adminUser.update({ where: { id }, data: { passwordHash: await hashPassword(password) } });
    return successResponse({ updated: true });
  } catch (error) {
    return errorResponse(error);
  }
});

export const DELETE = adminGuard(async (
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) => {
  try {
    const { id } = await params;
    const session = await getAdminSession();
    if (session?.uid === id) throw new ValidationError("Не можна видалити власний акаунт");

    const user = await prisma.adminUser.findUnique({ where: { id } });
    if (!user) throw new NotFoundError("AdminUser", id);
    if (user.role === "admin" && (await prisma.adminUser.count({ where: { role: "admin" } })) <= 1) {
      throw new ValidationError("Не можна видалити останнього адміністратора");
    }

    await prisma.adminUser.delete({ where: { id } });
    return successResponse({ deleted: true });
  } catch (error) {
    return errorResponse(error);
  }
});
