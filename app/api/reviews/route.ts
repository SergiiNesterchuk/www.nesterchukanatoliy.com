import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/shared/db";
import { z } from "zod";

const reviewSchema = z.object({
  productId: z.string().min(1),
  customerName: z.string().min(2, "Вкажіть ім'я").max(100),
  customerEmail: z.string().email().max(200).optional().or(z.literal("")),
  rating: z.coerce.number().int().min(1).max(5),
  text: z.string().min(10, "Мінімум 10 символів").max(2000),
});

// GET: approved reviews with pagination + stats
export async function GET(request: NextRequest) {
  const productId = request.nextUrl.searchParams.get("productId");
  if (!productId) return NextResponse.json({ success: true, data: [], stats: null });

  const limit = parseInt(request.nextUrl.searchParams.get("limit") || "5", 10);
  const offset = parseInt(request.nextUrl.searchParams.get("offset") || "0", 10);

  // Сортуємо за датою, яку бачить покупець (displayDate ?? createdAt), нові зверху.
  // Prisma не вміє ORDER BY COALESCE, тому спершу беремо легкий список id+дат.
  // Без цього відгуки покупців (displayDate = null) опинялись під адмінськими.
  const allDates = await prisma.productReview.findMany({
    where: { productId, status: "approved" },
    select: { id: true, displayDate: true, createdAt: true },
  });
  const pageIds = allDates
    .sort((a, b) => (b.displayDate ?? b.createdAt).getTime() - (a.displayDate ?? a.createdAt).getTime())
    .slice(offset, offset + limit)
    .map((r) => r.id);

  const [rows, total, stats] = await Promise.all([
    prisma.productReview.findMany({
      where: { id: { in: pageIds } },
      select: {
        id: true, customerName: true, rating: true, text: true, displayDate: true, createdAt: true,
        replies: {
          where: { status: "approved" },
          orderBy: { createdAt: "desc" },
          select: { id: true, authorName: true, text: true, source: true, createdAt: true },
        },
      },
    }),
    prisma.productReview.count({ where: { productId, status: "approved" } }),
    prisma.productReview.aggregate({
      where: { productId, status: "approved" },
      _avg: { rating: true },
      _count: true,
    }),
  ]);

  const byId = new Map(rows.map((r) => [r.id, r]));
  const reviews = pageIds.map((id) => byId.get(id)).filter((r) => r !== undefined);

  return NextResponse.json({
    success: true,
    data: reviews,
    stats: {
      averageRating: stats._avg.rating ? Math.round(stats._avg.rating * 10) / 10 : 0,
      totalCount: stats._count,
    },
    pagination: { total, limit, offset, hasMore: offset + limit < total },
  });
}

// POST: submit new review (pending moderation)
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const data = reviewSchema.parse(body);

    const review = await prisma.productReview.create({
      data: {
        productId: data.productId,
        customerName: data.customerName,
        customerEmail: data.customerEmail || null,
        rating: data.rating,
        text: data.text,
        status: "pending",
        source: "customer",
      },
    });

    return NextResponse.json({
      success: true,
      data: { id: review.id },
      message: "Дякуємо! Відгук буде опубліковано після модерації.",
    });
  } catch (error) {
    const message = error instanceof z.ZodError
      ? error.issues.map((i) => i.message).join("; ")
      : "Помилка відправки відгуку";
    return NextResponse.json({ success: false, error: { message } }, { status: 400 });
  }
}
