import { NextRequest, NextResponse } from "next/server";
import { runStockQueue } from "@/services/StockNotifier";

/**
 * Запустити чергу листів «товар з'явився» вручну (зазвичай вона йде сама щогодини).
 * Call: POST /api/cron/stock-notifications?secret=CRON_SECRET
 */
export async function POST(request: NextRequest) {
  const secret = request.nextUrl.searchParams.get("secret");
  const expectedSecret = process.env.CRON_SECRET || process.env.ADMIN_JWT_SECRET;
  if (!expectedSecret || secret !== expectedSecret) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const result = await runStockQueue();
  return NextResponse.json({ success: true, data: result });
}
