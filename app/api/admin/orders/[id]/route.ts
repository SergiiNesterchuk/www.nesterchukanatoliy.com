import { NextRequest } from "next/server";
import { prisma } from "@/shared/db";
import { adminGuard, getAdminSession } from "@/shared/admin-auth";
import { successResponse, errorResponse } from "@/shared/api-response";
import { describeCrmSyncProblem } from "@/shared/crm-sync-problems";

export const GET = adminGuard(async (
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) => {
  try {
    const { id } = await params;
    const order = await prisma.order.findUnique({
      where: { id },
      include: {
        items: true,
        payments: { orderBy: { createdAt: "desc" } },
        statusHistory: { orderBy: { createdAt: "desc" }, take: 50 },
      },
    });
    if (!order) return errorResponse(new Error("Order not found"));

    const integrationLogs = await prisma.integrationLog.findMany({
      where: { entityType: "order", entityId: id },
      orderBy: { createdAt: "desc" },
      take: 20,
    });

    const isAdmin = (await getAdminSession())?.role === "admin";
    return successResponse({ ...order, integrationLogs, crmSyncIssue: describeCrmSyncProblem(order), isAdmin });
  } catch (error) {
    return errorResponse(error);
  }
}, { roles: ["admin", "manager"] });
