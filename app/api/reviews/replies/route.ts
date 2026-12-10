import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/shared/db";
import { z } from "zod";

const replySchema = z.object({
  reviewId: z.string().min(1),
  authorName: z.string().trim().min(2, "Вкажіть ім'я").max(100),
  authorEmail: z.string().email().max(200).optional().or(z.literal("")),
  text: z.string().trim().min(2, "Напишіть відповідь").max(2000),
});

// POST: customer reply to an approved review (pending moderation)
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const data = replySchema.parse(body);

    const review = await prisma.productReview.findFirst({
      where: { id: data.reviewId, status: "approved" },
      select: { id: true },
    });
    if (!review) {
      return NextResponse.json({ success: false, error: { message: "Відгук не знайдено" } }, { status: 404 });
    }

    const reply = await prisma.reviewReply.create({
      data: {
        reviewId: review.id,
        authorName: data.authorName,
        authorEmail: data.authorEmail || null,
        text: data.text,
        status: "pending",
        source: "customer",
      },
    });

    return NextResponse.json({
      success: true,
      data: { id: reply.id },
      message: "Дякуємо! Відповідь буде опубліковано після модерації.",
    });
  } catch (error) {
    const message = error instanceof z.ZodError
      ? error.issues.map((i) => i.message).join("; ")
      : "Помилка відправки відповіді";
    return NextResponse.json({ success: false, error: { message } }, { status: 400 });
  }
}
