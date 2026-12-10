import { NextRequest } from "next/server";
import { prisma } from "@/shared/db";
import { adminGuard } from "@/shared/admin-auth";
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
    return successResponse(items, { total, page, pages: Math.ceil(total / limit), counts: { crmProblems } });
  } catch (error) {
    return errorResponse(error);
  }
});
