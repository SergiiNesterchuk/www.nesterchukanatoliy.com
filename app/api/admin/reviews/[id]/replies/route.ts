import { NextRequest } from "next/server";
import { prisma } from "@/shared/db";
import { adminGuard } from "@/shared/admin-auth";
import { successResponse, errorResponse } from "@/shared/api-response";
import { ValidationError } from "@/shared/errors";

// POST: admin reply to a review — published immediately
export const POST = adminGuard(async (
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) => {
  try {
    const { id } = await params;
    const body = await req.json();
    const text = typeof body.text === "string" ? body.text.trim() : "";
    if (!text) throw new ValidationError("Текст відповіді порожній");

    const reply = await prisma.reviewReply.create({
      data: {
        reviewId: id,
        authorName: (typeof body.authorName === "string" && body.authorName.trim()) || "Адміністратор",
        text,
        status: "approved",
        source: "admin",
        approvedAt: new Date(),
      },
    });
    return successResponse(reply, undefined, 201);
  } catch (error) {
    return errorResponse(error);
  }
});
