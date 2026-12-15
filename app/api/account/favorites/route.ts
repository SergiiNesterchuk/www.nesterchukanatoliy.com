import { NextRequest } from "next/server";
import { prisma } from "@/shared/db";
import { successResponse } from "@/shared/api-response";
import { accountErrorResponse, getAccountUser, requireAccountUser } from "@/shared/account";
import { ValidationError } from "@/shared/errors";

export const dynamic = "force-dynamic";

/** Чи товар в обраному. Без входу — loggedIn: false (кнопка веде на вхід). */
export async function GET(request: NextRequest) {
  try {
    const user = await getAccountUser();
    const productId = request.nextUrl.searchParams.get("productId") || "";
    if (!user) return successResponse({ loggedIn: false, isFavorite: false });
    const favorite = productId
      ? await prisma.favorite.findUnique({ where: { userId_productId: { userId: user.id, productId } } })
      : null;
    return successResponse({ loggedIn: true, isFavorite: !!favorite });
  } catch (error) {
    return accountErrorResponse(error);
  }
}

async function readProductId(request: NextRequest): Promise<string> {
  const body = await request.json().catch(() => ({}));
  const productId = typeof body.productId === "string" ? body.productId : "";
  if (!productId) throw new ValidationError("Не вказано товар");
  return productId;
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireAccountUser();
    const productId = await readProductId(request);
    const product = await prisma.product.findFirst({ where: { id: productId, isActive: true }, select: { id: true } });
    if (!product) throw new ValidationError("Товар не знайдено");
    await prisma.favorite.upsert({
      where: { userId_productId: { userId: user.id, productId } },
      update: {},
      create: { userId: user.id, productId },
    });
    return successResponse({ isFavorite: true });
  } catch (error) {
    return accountErrorResponse(error);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const user = await requireAccountUser();
    const productId = await readProductId(request);
    await prisma.favorite.deleteMany({ where: { userId: user.id, productId } });
    return successResponse({ isFavorite: false });
  } catch (error) {
    return accountErrorResponse(error);
  }
}
