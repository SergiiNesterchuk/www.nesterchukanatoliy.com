import { NextRequest } from "next/server";
import { prisma } from "@/shared/db";
import { adminGuard, getAdminSession } from "@/shared/admin-auth";
import { successResponse, errorResponse } from "@/shared/api-response";
import { crmProblemWhere, describeCrmSyncProblem } from "@/shared/crm-sync-problems";

export const GET = adminGuard(async (req: NextRequest) => {
  try {
    const url = req.nextUrl;
    const page = parseInt(url.searchParams.get("page") || "1", 10);
    const limit = parseInt(url.searchParams.get("limit") || "50", 10);
    const search = url.searchParams.get("search") || "";
    const status = url.searchParams.get("status") || "";
    const crm = url.searchParams.get("crm") || "";
    const skip = (page - 1) * limit;

    const where: Record<string, unknown> = {};
    if (status) where.status = status;
    // AND, щоб OR пошуку не конфліктував з OR фільтра проблем
    if (crm === "problems") where.AND = [crmProblemWhere()];
    if (search) {
      where.OR = [
        { orderNumber: { contains: search, mode: "insensitive" } },
        { customerName: { contains: search, mode: "insensitive" } },
        { customerPhone: { contains: search } },
        { customerEmail: { contains: search, mode: "insensitive" } },
      ];
      // Телефон у будь-якому вигляді (093 000 30 08, 0930003008, +380…) → цифри без 380/0 на початку
      let phoneDigits = search.replace(/\D/g, "");
      if (phoneDigits.startsWith("380")) phoneDigits = phoneDigits.slice(3);
      phoneDigits = phoneDigits.replace(/^0+/, "");
      if (phoneDigits.length >= 4) {
        (where.OR as unknown[]).push({ customerPhone: { contains: phoneDigits } });
      }
    }

    const [rows, total, crmProblems] = await Promise.all([
      prisma.order.findMany({
        where,
        include: { items: true },
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
      prisma.order.count({ where }),
      prisma.order.count({ where: crmProblemWhere() }),
    ]);

    const items = rows.map((o) => ({ ...o, crmSyncIssue: describeCrmSyncProblem(o) }));
    // isAdmin — чи показувати дії лише для адміна (сервер їх і так не дасть виконати менеджеру)
    const isAdmin = (await getAdminSession())?.role === "admin";
    return successResponse(items, { total, page, pages: Math.ceil(total / limit), counts: { crmProblems }, isAdmin });
  } catch (error) {
    return errorResponse(error);
  }
}, { roles: ["admin", "manager"] });
