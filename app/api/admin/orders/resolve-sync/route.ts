import { NextRequest } from "next/server";
import { prisma } from "@/shared/db";
import { adminGuard } from "@/shared/admin-auth";
import { successResponse, errorResponse } from "@/shared/api-response";
import { ValidationError } from "@/shared/errors";
import { crmProblemWhere } from "@/shared/crm-sync-problems";

// POST: позначити проблеми синхронізації KeyCRM вирішеними.
// Body: { ids: string[] } — конкретні замовлення, або { all: true } — усі поточні проблемні.
export const POST = adminGuard(async (req: NextRequest) => {
  try {
    const body = await req.json();
    const ids: unknown = body.ids;

    let where;
    if (body.all === true) {
      where = crmProblemWhere();
    } else if (Array.isArray(ids) && ids.length > 0 && ids.every((id) => typeof id === "string")) {
      where = { id: { in: ids as string[] } };
    } else {
      throw new ValidationError("Вкажіть ids або all: true");
    }

    const result = await prisma.order.updateMany({
      where,
      data: { keycrmSyncResolvedAt: new Date() },
    });
    return successResponse({ resolved: result.count });
  } catch (error) {
    return errorResponse(error);
  }
});
