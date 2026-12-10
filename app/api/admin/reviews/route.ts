import { NextRequest } from "next/server";
import { prisma } from "@/shared/db";
import { adminGuard } from "@/shared/admin-auth";
import { successResponse, errorResponse } from "@/shared/api-response";

export const GET = adminGuard(async (req: NextRequest) => {
  try {
    const status = req.nextUrl.searchParams.get("status") || "";
    // "replies_pending" — відгуки, під якими є відповіді покупців на модерації
    const where = status === "replies_pending"
      ? { replies: { some: { status: "pending" } } }
      : status && status !== "all" ? { status } : {};

    const [reviews, pendingReplies] = await Promise.all([
      prisma.productReview.findMany({
        where,
        include: {
          product: { select: { name: true, slug: true } },
          replies: { orderBy: { createdAt: "desc" } },
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      prisma.reviewReply.count({ where: { status: "pending" } }),
    ]);
    return successResponse(reviews, { counts: { pendingReplies } });
  } catch (error) {
    return errorResponse(error);
  }
});

export const POST = adminGuard(async (req: NextRequest) => {
  try {
    const body = await req.json();
    const review = await prisma.productReview.create({
      data: {
        productId: body.productId,
        customerName: body.customerName || "Адміністратор",
        rating: body.rating || 5,
        text: body.text,
        status: "approved",
        source: "admin",
        displayDate: body.displayDate ? new Date(body.displayDate) : new Date(),
        approvedAt: new Date(),
      },
    });
    return successResponse(review, undefined, 201);
  } catch (error) {
    return errorResponse(error);
  }
});
