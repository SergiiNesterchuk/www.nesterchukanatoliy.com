/**
 * ⚠️ TEST ONLY — НЕ МЕРЖИТИ В ПРОД. Лише для тестового сайту (TestoviySite), гілка garden-protection.
 *
 * Тестові товари-препарати Syngenta для розділу «Захист саду» (артикули з shared/garden/data.ts).
 * Ціни — ТИМЧАСОВІ (справжніх цін НК Рекорд ще немає), фото — згенеровані обкладинки в test-only/garden/.
 *
 *   DATABASE_URL=<staging> S3_*=<staging> npx tsx scripts/test-only/seed-garden-preps.ts          # додати / оновити
 *   DATABASE_URL=<staging> S3_*=<staging> npx tsx scripts/test-only/seed-garden-preps.ts --remove # прибрати
 */
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import pg from "pg";
import sharp from "sharp";
import { deleteFile, uploadFile } from "@/shared/storage";
import { PREPS, type PrepKey } from "@/shared/garden/data";

const STAGING_DB_HOST = "yamanote.proxy.rlwy.net:21292";
const CATEGORY_SLUG = "test-preparaty-syngenta";
const IMAGE_FOLDER = "test-only/garden";

/** ТИМЧАСОВІ ціни, грн за пакетик — замінити цінами НК Рекорд. */
const TEST_PRICES: Partial<Record<PrepKey, number>> = {
  horus: 45, skor: 38, switch: 146, tiovit: 25, engio: 42, aktara: 40, proklaim: 48, miravis: 70, topaz: 30, aktelik: 32,
};

function esc(s: string) { return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }

async function cover(name: string, pack: string, kind: string): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800">
  <rect width="600" height="800" fill="#eef6ff"/>
  <rect x="120" y="110" width="360" height="470" rx="22" fill="#ffffff" stroke="#1d4ed8" stroke-width="6"/>
  <text x="300" y="200" font-size="28" font-weight="700" text-anchor="middle" fill="#1d4ed8" font-family="Arial, Helvetica, sans-serif">SYNGENTA</text>
  <text x="300" y="330" font-size="60" font-weight="800" text-anchor="middle" fill="#0f172a" font-family="Arial, Helvetica, sans-serif">${esc(name)}</text>
  <text x="300" y="400" font-size="40" font-weight="700" text-anchor="middle" fill="#334155" font-family="Arial, Helvetica, sans-serif">${esc(pack)}</text>
  <text x="300" y="470" font-size="26" text-anchor="middle" fill="#64748b" font-family="Arial, Helvetica, sans-serif">${esc(kind)}</text>
  <text x="300" y="530" font-size="24" text-anchor="middle" fill="#64748b" font-family="Arial, Helvetica, sans-serif">заводський пакетик</text>
  <rect x="0" y="712" width="600" height="88" fill="#fef3c7"/>
  <text x="300" y="768" font-size="30" font-weight="700" text-anchor="middle" fill="#92400e" font-family="Arial, Helvetica, sans-serif">ТИМЧАСОВЕ ФОТО · ТЕСТ</text>
</svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 82 }).toBuffer();
}

async function main() {
  const url = process.env.DATABASE_URL || "";
  if (!url.includes(STAGING_DB_HOST)) throw new Error("Лише для тестової БД (TestoviySite). Перевірте DATABASE_URL.");
  const prisma = new PrismaClient({ adapter: new PrismaPg(new pg.Pool({ connectionString: url })) });
  try {
    const preps = Object.values(PREPS).filter((p) => p.key !== "bordeaux");
    const skus = preps.map((p) => p.sku);
    const old = await prisma.productImage.findMany({ where: { product: { sku: { in: skus } } }, select: { url: true } });
    for (const img of old) if (img.url.includes(`/${IMAGE_FOLDER}/`)) await deleteFile(img.url).catch(() => {});
    const del = await prisma.product.deleteMany({ where: { sku: { in: skus } } });
    if (process.argv.includes("--remove")) {
      await prisma.category.deleteMany({ where: { slug: CATEGORY_SLUG } });
      console.log(`Видалено тестових препаратів: ${del.count}`);
      return;
    }
    const category = await prisma.category.upsert({
      where: { slug: CATEGORY_SLUG },
      update: { isActive: true },
      create: { name: "Препарати Syngenta (ТЕСТ)", slug: CATEGORY_SLUG, description: "Тестова категорія — лише на тестовому сайті. Ціни тимчасові.", sortOrder: 36, isActive: true },
    });
    let sort = 0;
    for (const p of preps) {
      const price = TEST_PRICES[p.key]!;
      await prisma.product.create({
        data: {
          sku: p.sku,
          name: `${p.name} ${p.pack} (Syngenta)`,
          slug: `test-preparat-${p.key}`,
          shortDescription: `${p.kind[0].toUpperCase()}${p.kind.slice(1)}. ${p.dilution}. ТЕСТОВИЙ ТОВАР, ціна тимчасова.`,
          description: `<div style="background:#fef3c7; border:2px solid #d97706; padding:12px; border-radius:10px;"><strong>⚠️ ТЕСТОВИЙ ТОВАР</strong> — лише на тестовому сайті. Ціна й фото тимчасові.</div><p><strong>${esc(p.name)}</strong>, заводський пакетик ${esc(p.pack)} — ${esc(p.kind)}.</p><p><strong>Як розводити:</strong> ${esc(p.dilution)}, строго за етикеткою Syngenta.</p>`,
          price: price * 100,
          stockStatus: "in_stock",
          quantity: null,
          isActive: true,
          sortOrder: sort++,
          categoryId: category.id,
          images: { create: [{ url: await uploadFile(await cover(p.name, p.pack, p.kind), "cover.jpg", IMAGE_FOLDER, "image/jpeg"), alt: `${p.name} ${p.pack} — тимчасове фото`, sortOrder: 0 }] },
        },
      });
      console.log(`+ ${p.name} ${p.pack} — ${price} грн (${p.sku})`);
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
