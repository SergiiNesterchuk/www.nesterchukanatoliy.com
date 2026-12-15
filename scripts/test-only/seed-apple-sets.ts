/**
 * ⚠️ TEST ONLY — НЕ МЕРЖИТИ В ПРОД. Лише для тестового сайту (TestoviySite).
 *
 * Пробні товари «Набори для обробітку яблуні Syngenta» (6 наборів × до 5 / до 15 дерев) у тестовій категорії,
 * щоб подивитись, як вони виглядають. Фото — тимчасові обкладинки, згенеровані тут; вантажаться у сховище фото
 * в окрему папку test-only/syngenta/ і видаляються разом із товарами (--remove). Наявність — «під замовлення».
 *
 * Потрібні також S3_* тестового сайту (як у його налаштуваннях Railway).
 *   DATABASE_URL=<staging> npx tsx scripts/test-only/seed-apple-sets.ts          # додати / оновити
 *   DATABASE_URL=<staging> npx tsx scripts/test-only/seed-apple-sets.ts --remove # прибрати все
 */
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import pg from "pg";
import sharp from "sharp";
import { deleteFile, uploadFile } from "@/shared/storage";

const IMAGE_FOLDER = "test-only/syngenta";

const STAGING_DB_HOST = "yamanote.proxy.rlwy.net:21292";
const CATEGORY_SLUG = "test-nabory-yablunia";
const SKU_PREFIX = "TEST-SYN-";
const BORDEAUX_SET_SLUG = "nabir-dlia-pryhotuvannia-30l-3-bordoskoi-sumishi";

interface Treatment {
  n: number | "season";
  title: string;           // «Хорус + Енжіо»
  phase: string;           // орієнтовна фаза
  goal: string;            // від чого
  preps: Array<{ name: string; what: string }>;
  price5: number | null;   // грн; null — від ціни бордоського набору
  price15: number | null;
}

const T: Treatment[] = [
  {
    n: 1, title: "Бордоська суміш", phase: "рання весна, по бруньках до розпускання («зелений конус»)",
    goal: "профілактика парші, плямистостей і зимуючих інфекцій",
    preps: [{ name: "Набір для 3% бордоської суміші на 30 л", what: "мідний купорос 900 г + негашене вапно 1,8 кг" }],
    price5: null, price15: null,
  },
  {
    n: 2, title: "Хорус + Енжіо", phase: "перед цвітінням («рожевий бутон»)",
    goal: "парша, моніліоз; квіткоїд, листокрутки, попелиця",
    preps: [{ name: "Хорус", what: "фунгіцид" }, { name: "Енжіо", what: "інсектицид" }],
    price5: 149, price15: 459,
  },
  {
    n: 3, title: "Скор + Енжіо", phase: "одразу після цвітіння (опадання пелюсток)",
    goal: "парша, борошниста роса; шкідники зав'язі",
    preps: [{ name: "Скор", what: "фунгіцид" }, { name: "Енжіо", what: "інсектицид" }],
    price5: 109, price15: 349,
  },
  {
    n: 4, title: "Скор + Проклейм", phase: "ріст зав'язі (плід розміром з лісовий горіх)",
    goal: "парша, борошниста роса; яблунева плодожерка, листовійки",
    preps: [{ name: "Скор", what: "фунгіцид" }, { name: "Проклейм", what: "інсектицид" }],
    price5: 129, price15: 399,
  },
  {
    n: 5, title: "Скор + Тіовіт Джет + Актара", phase: "ріст плодів (початок літа)",
    goal: "парша, борошниста роса, кліщі; попелиця та інші сисні шкідники",
    preps: [{ name: "Скор", what: "фунгіцид" }, { name: "Тіовіт Джет", what: "фунгіцид-акарицид (сірка)" }, { name: "Актара", what: "інсектицид" }],
    price5: 179, price15: 549,
  },
  {
    n: "season", title: "Весь сезон (обробітки 1–5)", phase: "від ранньої весни до росту плодів",
    goal: "повна схема захисту яблуні на сезон",
    preps: [],
    price5: 1066, price15: 2756,
  },
];

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Тимчасова обкладинка 600×800 (як картка товару 3:4) з позначкою «ТИМЧАСОВЕ ФОТО». */
async function cover(t: Treatment, trees: 5 | 15): Promise<Buffer> {
  const head = t.n === "season" ? "ВЕСЬ СЕЗОН" : `ОБРОБІТОК ${t.n}`;
  const lines = t.n === "season" ? ["Обробітки 1–5", "бордоська + Syngenta"] : t.title.split(" + ").map((x, i, a) => (i < a.length - 1 ? `${x} +` : x));
  const lineSvg = lines.map((l, i) => `<text x="300" y="${380 + i * 62}" font-size="46" font-weight="700" text-anchor="middle" fill="#14532d">${esc(l)}</text>`).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800">
  <rect width="600" height="800" fill="#f0fdf4"/>
  <rect x="24" y="24" width="552" height="752" rx="28" fill="#ffffff" stroke="#16a34a" stroke-width="6"/>
  <text x="300" y="120" font-size="30" font-weight="700" text-anchor="middle" fill="#16a34a" font-family="Arial, Helvetica, sans-serif">НАБІР ДЛЯ ЯБЛУНІ</text>
  <text x="300" y="250" font-size="64" font-weight="800" text-anchor="middle" fill="#15803d" font-family="Arial, Helvetica, sans-serif">${esc(head)}</text>
  <g font-family="Arial, Helvetica, sans-serif">${lineSvg}</g>
  <rect x="150" y="${400 + lines.length * 62}" width="300" height="70" rx="35" fill="#16a34a"/>
  <text x="300" y="${447 + lines.length * 62}" font-size="34" font-weight="700" text-anchor="middle" fill="#ffffff" font-family="Arial, Helvetica, sans-serif">до ${trees} дерев</text>
  <text x="300" y="690" font-size="26" text-anchor="middle" fill="#6b7280" font-family="Arial, Helvetica, sans-serif">препарати Syngenta · заводські пакетики</text>
  <rect x="24" y="712" width="552" height="64" fill="#fef3c7"/>
  <text x="300" y="754" font-size="28" font-weight="700" text-anchor="middle" fill="#92400e" font-family="Arial, Helvetica, sans-serif">ТИМЧАСОВЕ ФОТО · ТЕСТ</text>
</svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 82 }).toBuffer();
}

function description(t: Treatment, trees: 5 | 15, bordeauxSets: number): string {
  const packs = trees === 5 ? 2 : 6;
  const warning = `<div style="background:#fef3c7; border:2px solid #d97706; padding:12px; border-radius:10px; margin:0 0 15px;"><strong>⚠️ ТЕСТОВИЙ ТОВАР</strong> — лише на тестовому сайті, щоб подивитись вигляд картки. Фото тимчасові. Фази обробітків орієнтовні — потребують перевірки.</div>`;
  const label = `<p><strong>Як розводити:</strong> кожен препарат — строго за етикеткою Syngenta на пакетику (дозування, об'єм робочого розчину, строки очікування, засоби захисту). Розчин готуйте перед самим обприскуванням.</p>`;
  const onlyApple = `<p>🍏 <strong>Лише для яблуні.</strong> Для інших культур склад і норми інші.</p>`;

  if (t.n === "season") {
    const rows = T.filter((x) => x.n !== "season").map((x) => `<li><strong>Обробіток ${x.n} — ${esc(x.title)}</strong>: ${esc(x.phase)}</li>`).join("");
    return `${warning}<h2>🍎 Набір для яблуні на весь сезон — до ${trees} дерев</h2>
<p>Усі 5 обробітків за схемою: ${esc(t.goal)}. Кожен обробіток — окремим пакетом, щоб не переплутати.</p>
<div style="background:#e8f1fb; border:2px solid #2b6cb0; padding:15px; border-radius:10px; margin:15px 0;"><h3 style="margin-top:0;">✅ Що в наборі</h3><ul>${rows}</ul>
<p>Обробіток 1: ${bordeauxSets} ${bordeauxSets === 1 ? "набір" : "набори"} для 3% бордоської суміші на 30 л. Обробітки 2–5: препарати Syngenta у заводських пакетиках — по ${packs} шт кожного препарату.</p></div>
${label}${onlyApple}`;
  }

  const items = t.n === 1
    ? `<li><strong>${bordeauxSets} ${bordeauxSets === 1 ? "набір" : "набори"}</strong> для 3% бордоської суміші на 30 л (${esc(t.preps[0].what)} у кожному)</li>`
    : t.preps.map((p) => `<li><strong>${esc(p.name)}</strong> (${esc(p.what)}) — ${packs} заводських ${packs === 2 ? "пакетики" : "пакетиків"}</li>`).join("");
  return `${warning}<h2>🍎 Обробіток ${t.n} — ${esc(t.title)} · до ${trees} дерев</h2>
<p><strong>Коли:</strong> ${esc(t.phase)}.<br><strong>Від чого:</strong> ${esc(t.goal)}.</p>
<div style="background:#e8f1fb; border:2px solid #2b6cb0; padding:15px; border-radius:10px; margin:15px 0;"><h3 style="margin-top:0;">✅ Склад набору</h3><ul>${items}</ul>
<p>Розраховано на обприскування <strong>до ${trees} дерев</strong>.</p></div>
${t.n === 1 ? `<p><strong>Як готувати:</strong> за інструкцією на пакеті набору бордоської суміші.</p>` : label}${onlyApple}`;
}

async function main() {
  const url = process.env.DATABASE_URL || "";
  if (!url.includes(STAGING_DB_HOST)) throw new Error("Лише для тестової БД (TestoviySite). Перевірте DATABASE_URL.");
  const prisma = new PrismaClient({ adapter: new PrismaPg(new pg.Pool({ connectionString: url })) });

  try {
    const remove = process.argv.includes("--remove");
    // Прибрати попередню версію (повторний запуск оновлює) — разом із тестовими фото у сховищі
    const oldImages = await prisma.productImage.findMany({ where: { product: { sku: { startsWith: SKU_PREFIX } } }, select: { url: true } });
    for (const img of oldImages) {
      if (img.url.includes(`/${IMAGE_FOLDER}/`)) await deleteFile(img.url).catch((e) => console.warn("Не вдалося видалити фото", img.url, e));
    }
    const del = await prisma.product.deleteMany({ where: { sku: { startsWith: SKU_PREFIX } } });
    if (remove) {
      await prisma.category.deleteMany({ where: { slug: CATEGORY_SLUG } });
      console.log(`Видалено тестових товарів: ${del.count}, категорію ${CATEGORY_SLUG}`);
      return;
    }

    const bordeaux = await prisma.product.findUnique({ where: { slug: BORDEAUX_SET_SLUG }, select: { price: true } });
    if (!bordeaux) throw new Error("Немає наявного набору бордоської суміші");

    const category = await prisma.category.upsert({
      where: { slug: CATEGORY_SLUG },
      update: { isActive: true },
      create: { name: "Набори для яблуні (ТЕСТ)", slug: CATEGORY_SLUG, description: "Тестова категорія — лише на тестовому сайті", sortOrder: 35, isActive: true },
    });

    let sort = 0;
    for (const t of T) {
      for (const trees of [5, 15] as const) {
        const bordeauxSets = trees === 5 ? 1 : 2;
        const price = (trees === 5 ? t.price5 : t.price15) ?? bordeaux.price / 100 * bordeauxSets;
        const key = t.n === "season" ? "sezon" : `${t.n}`;
        const name = t.n === "season"
          ? `Набір для яблуні: весь сезон (обробітки 1–5), до ${trees} дерев`
          : `Набір для яблуні: обробіток ${t.n} — ${t.title}, до ${trees} дерев`;
        await prisma.product.create({
          data: {
            sku: `${SKU_PREFIX}${key.toUpperCase()}-${trees}`,
            name,
            slug: `test-yablunia-obrobitok-${key}-${trees}-derev`,
            shortDescription: t.n === "season"
              ? `Усі 5 обробітків яблуні на сезон, до ${trees} дерев. ТЕСТОВИЙ ТОВАР.`
              : `${t.phase[0].toUpperCase()}${t.phase.slice(1)}. ${t.n === 1 ? `${bordeauxSets} ${bordeauxSets === 1 ? "набір" : "набори"} бордоської суміші` : `Syngenta: ${t.preps.map((p) => p.name).join(" + ")}, по ${trees === 5 ? 2 : 6} пакетиків`}. ТЕСТОВИЙ ТОВАР.`,
            description: description(t, trees, bordeauxSets),
            price: Math.round(price * 100),
            stockStatus: "preorder",
            quantity: null,
            isActive: true,
            sortOrder: sort++,
            metaTitle: `${name} (тест)`,
            categoryId: category.id,
            images: { create: [{ url: await uploadFile(await cover(t, trees), "cover.jpg", IMAGE_FOLDER, "image/jpeg"), alt: `${name} — тимчасове фото`, sortOrder: 0 }] },
          },
        });
        console.log(`+ ${name} — ${price} грн`);
      }
    }
    console.log(`Готово: ${sort} тестових товарів у категорії «${category.name}»`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
