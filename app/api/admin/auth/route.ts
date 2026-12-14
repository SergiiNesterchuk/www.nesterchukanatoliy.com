import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/shared/db";
import { successResponse, errorResponse } from "@/shared/api-response";
import { ValidationError } from "@/shared/errors";
import { hashPassword, verifyPassword } from "@/shared/password";
import { ADMIN_COOKIE, ADMIN_SESSION_TTL_SECONDS, createAdminSessionToken } from "@/shared/admin-session";

export async function POST(request: NextRequest) {
  try {
    const { email, password } = await request.json();

    if (!email || !password) {
      return errorResponse(new ValidationError("Введіть email і пароль."));
    }

    const user = await prisma.adminUser.findFirst({
      where: { email: { equals: String(email).trim(), mode: "insensitive" } },
    });

    if (!user || (user.role !== "admin" && user.role !== "manager")) {
      return NextResponse.json(
        { success: false, error: { code: "AUTH_FAILED", message: "Невірні дані" } },
        { status: 401 }
      );
    }

    const { ok, needsRehash } = await verifyPassword(String(password), user.passwordHash);
    if (!ok) {
      return NextResponse.json(
        { success: false, error: { code: "AUTH_FAILED", message: "Невірні дані" } },
        { status: 401 }
      );
    }

    // Старий хеш (sha256 без солі) — оновити до scrypt
    if (needsRehash) {
      await prisma.adminUser.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(String(password)) } });
    }

    // Підписана сесія: id користувача, роль, термін дії
    const token = await createAdminSessionToken(user.id, user.role);

    const response = successResponse({ name: user.name, email: user.email, role: user.role });
    response.cookies.set(ADMIN_COOKIE, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: ADMIN_SESSION_TTL_SECONDS,
      path: "/",
    });

    return response;
  } catch (error) {
    return errorResponse(error);
  }
}
