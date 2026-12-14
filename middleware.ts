import { NextRequest, NextResponse } from "next/server";
import { ADMIN_COOKIE, canManagerOpenPage, verifyAdminSessionToken } from "@/shared/admin-session";

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Admin page auth check (не API — API routes перевіряють сесію і роль самостійно через adminGuard)
  if (pathname.startsWith("/admin") && !pathname.startsWith("/admin/login") && !pathname.startsWith("/api/")) {
    const session = await verifyAdminSessionToken(request.cookies.get(ADMIN_COOKIE)?.value);
    if (!session) {
      return NextResponse.redirect(new URL("/admin/login?expired=1", request.url));
    }
    // Менеджер бачить лише замовлення
    if (session.role === "manager" && !canManagerOpenPage(pathname)) {
      return NextResponse.redirect(new URL("/admin/orders", request.url));
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/admin/:path*"],
};
