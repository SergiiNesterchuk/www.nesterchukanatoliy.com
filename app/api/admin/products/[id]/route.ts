import { NextRequest } from "next/server";
import { prisma } from "@/shared/db";
import { adminGuard } from "@/shared/admin-auth";
import { productUpdateSchema } from "@/validators/admin.schema";
import { successResponse, errorResponse } from "@/shared/api-response";
import { deleteFile } from "@/shared/storage";
import { assertSlugAvailable } from "@/shared/slug-namespace";
import { ValidationError } from "@/shared/errors";

export const GET = adminGuard(async (
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) => {
  try {
    const { id } = await params;
    const product = await prisma.product.findUnique({
      where: { id },
      include: {
        category: true,
        images: { orderBy: { sortOrder: "asc" } },
      },
    });
    if (!product) {
      return errorResponse(new Error("Product not found"));
    }
    return successResponse(product);
  } catch (error) {
    return errorResponse(error);
  }
});

export const PUT = adminGuard(async (
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) => {
  try {
    const { id } = await params;
    const body = await req.json();

    // Preprocess: convert empty strings to null for optional numeric fields
    if (body.compareAtPrice === "" || body.compareAtPrice === null) body.compareAtPrice = undefined;
    if (body.quantity === "" || body.quantity === null) body.quantity = undefined;
    if (body.sortOrder === "") body.sortOrder = 0;

    const data = productUpdateSchema.parse(body);

    if (data.slug) {
      await assertSlugAvailable(data.slug, { type: "product", id });
    }
    if (data.sku) {
      const conflict = await prisma.product.findFirst({
        where: { sku: data.sku, NOT: { id } },
      });
      if (conflict) throw new ValidationError("SKU вже існує");
    }

    const updateData: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(data)) {
      if (value !== undefined) {
        updateData[key] = value === "" ? null : value;
      }
    }

    const before = await prisma.product.findUnique({ where: { id }, select: { stockStatus: true } });
    const product = await prisma.product.update({
      where: { id },
      data: updateData,
      include: { category: true, images: true },
    });

    // Товар повернувся в наявність — листи тим, хто просив повідомити (не блокує збереження)
    if (before && before.stockStatus !== "in_stock" && product.stockStatus === "in_stock") {
      import("@/services/StockNotifier")
        .then(({ notifyBackInStock }) => notifyBackInStock(id))
        .catch((e) => console.error("[Admin] Back-in-stock notify failed:", e instanceof Error ? e.message : e));
    }
    return successResponse(product);
  } catch (error) {
    console.error("[Admin] Product update failed:", error instanceof Error ? error.message : error);
    return errorResponse(error);
  }
});

export const DELETE = adminGuard(async (
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) => {
  try {
    const { id } = await params;
    // Видалити images з R2 перед видаленням product
    const images = await prisma.productImage.findMany({ where: { productId: id }, select: { url: true } });
    await prisma.product.delete({ where: { id } });
    // Cleanup R2 (non-blocking, не ламає основний flow)
    for (const img of images) {
      deleteFile(img.url).catch(() => {});
    }
    return successResponse({ deleted: true });
  } catch (error) {
    return errorResponse(error);
  }
});
