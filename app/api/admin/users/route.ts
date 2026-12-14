import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/shared/db";
import { adminGuard } from "@/shared/admin-auth";
import { successResponse, errorResponse } from "@/shared/api-response";
import { ValidationError } from "@/shared/errors";
import { hashPassword, MIN_PASSWORD_LENGTH } from "@/shared/password";
import { ADMIN_ROLES } from "@/shared/admin-session";

const createUserSchema = z.object({
  email: z.string().trim().toLowerCase().email("Невірний email").max(255),
  name: z.string().trim().min(1, "Вкажіть ім'я").max(100),
  password: z.string().min(MIN_PASSWORD_LENGTH, `Пароль — щонайменше ${MIN_PASSWORD_LENGTH} символів`).max(200),
  role: z.enum(ADMIN_ROLES as [string, ...string[]]).default("manager"),
});

const userSelect = { id: true, email: true, name: true, role: true, createdAt: true } as const;

// Користувачі адмінки — лише для ролі admin (adminGuard за замовчуванням)
export const GET = adminGuard(async () => {
  try {
    const users = await prisma.adminUser.findMany({ select: userSelect, orderBy: { createdAt: "asc" } });
    return successResponse(users);
  } catch (error) {
    return errorResponse(error);
  }
});

export const POST = adminGuard(async (req: NextRequest) => {
  try {
    const data = createUserSchema.parse(await req.json());

    const existing = await prisma.adminUser.findFirst({ where: { email: { equals: data.email, mode: "insensitive" } } });
    if (existing) throw new ValidationError("Користувач з таким email вже існує");

    const user = await prisma.adminUser.create({
      data: { email: data.email, name: data.name, role: data.role, passwordHash: await hashPassword(data.password) },
      select: userSelect,
    });
    return successResponse(user, undefined, 201);
  } catch (error) {
    return errorResponse(error);
  }
});
