import { NextRequest } from "next/server";
import { adminGuard } from "@/shared/admin-auth";
import { KeyCRMService } from "@/services/KeyCRMService";
import { successResponse, errorResponse } from "@/shared/api-response";
import { AppError } from "@/shared/errors";

export const POST = adminGuard(async (
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) => {
  try {
    const { id } = await params;

    if (process.env.CRM_SYNC_ENABLED === "false") {
      throw new AppError("Синхронізація з KeyCRM вимкнена на цьому середовищі (CRM_SYNC_ENABLED=false)", "CRM_SYNC_DISABLED", 400);
    }

    const service = new KeyCRMService();
    const result = await service.retrySync(id);
    // retrySync не кидає помилок — повертає { success: false, error }; віддаємо причину в UI
    if (!result.success) {
      throw new AppError(result.error || "Невідома помилка синхронізації", "CRM_SYNC_FAILED", 502);
    }
    return successResponse(result);
  } catch (error) {
    return errorResponse(error);
  }
}, { roles: ["admin", "manager"] });
