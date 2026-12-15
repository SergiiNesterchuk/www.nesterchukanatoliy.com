import { NextRequest } from "next/server";
import { successResponse } from "@/shared/api-response";
import { accountErrorResponse, requireAccountUser } from "@/shared/account";
import { addressSchema } from "@/validators/account.schema";
import { AddressService } from "@/services/AddressService";

type Params = { params: Promise<{ id: string }> };

export async function PUT(request: NextRequest, { params }: Params) {
  try {
    const user = await requireAccountUser();
    const { id } = await params;
    const input = addressSchema.parse(await request.json());
    return successResponse(await AddressService.update(user.id, id, input));
  } catch (error) {
    return accountErrorResponse(error);
  }
}

/** Зробити адресу основною. */
export async function PATCH(_request: NextRequest, { params }: Params) {
  try {
    const user = await requireAccountUser();
    const { id } = await params;
    await AddressService.setDefault(user.id, id);
    return successResponse({ id, isDefault: true });
  } catch (error) {
    return accountErrorResponse(error);
  }
}

export async function DELETE(_request: NextRequest, { params }: Params) {
  try {
    const user = await requireAccountUser();
    const { id } = await params;
    await AddressService.remove(user.id, id);
    return successResponse({ deleted: true });
  } catch (error) {
    return accountErrorResponse(error);
  }
}
