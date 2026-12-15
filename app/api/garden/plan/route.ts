import { NextRequest } from "next/server";
import { successResponse } from "@/shared/api-response";
import { accountErrorResponse, getAccountUser, requireAccountUser } from "@/shared/account";
import { gardenPlanSchema } from "@/validators/garden.schema";
import { GardenService } from "@/services/GardenService";

export const dynamic = "force-dynamic";

/** Збережений план покупця (або loggedIn: false — план лише в браузері). */
export async function GET() {
  try {
    const user = await getAccountUser();
    if (!user) return successResponse({ loggedIn: false, plan: null });
    const plan = await GardenService.latestForUser(user.id, user.email);
    return successResponse({ loggedIn: true, plan });
  } catch (error) {
    return accountErrorResponse(error);
  }
}

/** «Зберегти план у кабінет». */
export async function PUT(request: NextRequest) {
  try {
    const user = await requireAccountUser();
    const input = gardenPlanSchema.parse(await request.json());
    const plan = await GardenService.saveForUser(user.id, input);
    return successResponse({ plan });
  } catch (error) {
    return accountErrorResponse(error);
  }
}
