import { NextRequest } from "next/server";
import { successResponse } from "@/shared/api-response";
import { accountErrorResponse, requireAccountUser } from "@/shared/account";
import { addressSchema } from "@/validators/account.schema";
import { AddressService } from "@/services/AddressService";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { id } = await requireAccountUser();
    return successResponse(await AddressService.listWithCheck(id));
  } catch (error) {
    return accountErrorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { id } = await requireAccountUser();
    const input = addressSchema.parse(await request.json());
    return successResponse(await AddressService.create(id, input), undefined, 201);
  } catch (error) {
    return accountErrorResponse(error);
  }
}
