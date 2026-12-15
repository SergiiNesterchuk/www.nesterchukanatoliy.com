/**
 * Одноразово прив'язати старі замовлення до акаунтів покупців за email (Order.userId).
 * Чіпає лише замовлення без userId і не від'єднані видаленням акаунта; інші дані не змінює.
 * Кабінет і без цього показує такі замовлення за email — скрипт робить прив'язку явною.
 *
 *   DATABASE_URL=<url> npx tsx scripts/link-orders-to-users.ts          # лише показати
 *   DATABASE_URL=<url> npx tsx scripts/link-orders-to-users.ts --apply  # записати
 */
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import pg from "pg";

async function main() {
  const apply = process.argv.includes("--apply");
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is not set");
  const prisma = new PrismaClient({ adapter: new PrismaPg(new pg.Pool({ connectionString })) });

  const users = await prisma.user.findMany({ select: { id: true, email: true } });
  let total = 0;
  for (const user of users) {
    const where = {
      userId: null,
      accountUnlinkedAt: null,
      customerEmail: { equals: user.email, mode: "insensitive" as const },
    };
    const count = await prisma.order.count({ where });
    if (count === 0) continue;
    total += count;
    console.log(`${user.email}: ${count} замовлень`);
    if (apply) await prisma.order.updateMany({ where, data: { userId: user.id } });
  }
  console.log(apply ? `Прив'язано: ${total}` : `Буде прив'язано: ${total} (запустіть з --apply)`);
  await prisma.$disconnect();
}

main().catch((e) => { console.error(e); process.exit(1); });
