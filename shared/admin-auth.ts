import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/shared/db";
import { ADMIN_COOKIE, verifyAdminSessionToken, type AdminRole, type AdminSession } from "@/shared/admin-session";

/**
 * Сесія з перевіркою в БД: акаунт має існувати, роль береться з БД
 * (видалений або понижений користувач втрачає доступ одразу, а не після 24 год).
 */
async function resolveSession(token: string | undefined): Promise<AdminSession | null> {
  const session = await verifyAdminSessionToken(token);
  if (!session) return null;
  const user = await prisma.adminUser.findUnique({ where: { id: session.uid }, select: { role: true } });
  if (!user || (user.role !== "admin" && user.role !== "manager")) return null;
  return { ...session, role: user.role };
}

/** Поточна сесія адмінки для server components. */
export async function getAdminSession(): Promise<AdminSession | null> {
  const cookieStore = await cookies();
  return resolveSession(cookieStore.get(ADMIN_COOKIE)?.value);
}

export async function requireAdmin(): Promise<boolean> {
  return (await getAdminSession())?.role === "admin";
}

/**
 * Захист API route. За замовчуванням — лише роль admin;
 * менеджеру доступ дається явно: adminGuard(handler, { roles: ["admin", "manager"] }).
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
export function adminGuard<T extends (...args: any[]) => Promise<NextResponse>>(
  handler: T,
  options: { roles?: AdminRole[] } = {}
): T {
  const roles = options.roles || ["admin"];
  const wrapped = async (...args: any[]) => {
    const req = args[0] as NextRequest;
    const session = await resolveSession(req.cookies.get(ADMIN_COOKIE)?.value);
    if (!session) {
      return NextResponse.json(
        { success: false, error: { code: "UNAUTHORIZED", message: "Unauthorized" } },
        { status: 401 }
      );
    }
    if (!roles.includes(session.role)) {
      return NextResponse.json(
        { success: false, error: { code: "FORBIDDEN", message: "Недостатньо прав" } },
        { status: 403 }
      );
    }
    return handler(...args);
  };
  return wrapped as unknown as T;
}
