import { adminGuard } from "@/shared/admin-auth";
import { successResponse, errorResponse } from "@/shared/api-response";
import { sendPaidOrdersDigest } from "@/services/OrderPaidNotifier";

// POST: надіслати в Telegram-групу всі замовлення, оплачені за сьогодні (лише адмін)
export const POST = adminGuard(async () => {
  try {
    return successResponse(await sendPaidOrdersDigest());
  } catch (error) {
    return errorResponse(error);
  }
});
