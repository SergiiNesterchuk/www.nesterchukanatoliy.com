import { ProductRepository } from "@/repositories/ProductRepository";
import { SITE_NAME } from "@/shared/constants";
import { BRAND_NAME, absoluteUrl, htmlToPlainText, pageUrl } from "@/shared/seo";

// Фід Google Merchant Center (RSS 2.0 + namespace g:), з тих самих даних, що й сторінки товарів.
export const dynamic = "force-dynamic";

function xml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;")
    // символи, недопустимі в XML 1.0
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");
}

function merchantPrice(kopiyky: number): string {
  return `${(kopiyky / 100).toFixed(2)} UAH`;
}

export async function GET() {
  let products: Awaited<ReturnType<typeof ProductRepository.findAll>> = [];
  try {
    products = await ProductRepository.findAll();
  } catch {
    return new Response("Feed temporarily unavailable", { status: 503 });
  }

  const items = products
    .filter((p) => p.images.length > 0) // g:image_link обов'язковий
    .map((p) => {
      const description = htmlToPlainText(p.description) || htmlToPlainText(p.shortDescription) || p.name;
      // Як на сторінці (PriceDisplay): compareAtPrice > price — це стара ціна, price — поточна
      const hasDiscount = typeof p.compareAtPrice === "number" && p.compareAtPrice > p.price;
      const [cover, ...rest] = p.images.map((img) => absoluteUrl(img.url));
      // Передзамовлення не використовується, тож усе, що не in_stock → out_of_stock
      const availability = p.stockStatus === "in_stock" ? "in_stock" : "out_of_stock";

      return [
        "    <item>",
        `      <g:id>${xml(p.sku)}</g:id>`,
        `      <title>${xml(p.name)}</title>`,
        `      <description>${xml(description)}</description>`,
        `      <link>${xml(pageUrl(p.slug))}</link>`,
        `      <g:image_link>${xml(cover)}</g:image_link>`,
        ...rest.slice(0, 10).map((url) => `      <g:additional_image_link>${xml(url)}</g:additional_image_link>`),
        `      <g:availability>${availability}</g:availability>`,
        hasDiscount
          ? `      <g:price>${merchantPrice(p.compareAtPrice as number)}</g:price>\n      <g:sale_price>${merchantPrice(p.price)}</g:sale_price>`
          : `      <g:price>${merchantPrice(p.price)}</g:price>`,
        "      <g:condition>new</g:condition>",
        `      <g:brand>${xml(BRAND_NAME)}</g:brand>`,
        "      <g:identifier_exists>no</g:identifier_exists>",
        `      <g:product_type>${xml(p.category.name)}</g:product_type>`,
        "    </item>",
      ].join("\n");
    });

  const body = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">',
    "  <channel>",
    `    <title>${xml(SITE_NAME)}</title>`,
    `    <link>${xml(pageUrl())}</link>`,
    `    <description>${xml(`Товари — ${SITE_NAME}`)}</description>`,
    ...items,
    "  </channel>",
    "</rss>",
    "",
  ].join("\n");

  return new Response(body, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=0, s-maxage=900",
    },
  });
}
