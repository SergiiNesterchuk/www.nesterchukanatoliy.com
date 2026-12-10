import { SITE_NAME, SITE_URL, CONTACT, SOCIAL } from "./constants";
import { toHryvni } from "./money";
import { YOUTUBE_VIDEOS } from "./youtube-videos";

/** Назва організації в розмітці (як у шапці сайту). SITE_NAME лишається alternateName. */
export const ORG_NAME = "Магазин Нестерчука Анатолія";
export const BRAND_NAME = "Анатолій Нестерчук";
const ORG_ID = `${SITE_URL}/#organization`;
const WEBSITE_ID = `${SITE_URL}/#website`;

/**
 * Абсолютний URL сторінки без кінцевого слеша.
 * Сайт працює без trailingSlash і робить 308 з "/slug/" на "/slug",
 * тож canonical / sitemap / розмітка мають вказувати одразу на кінцеву адресу.
 */
export function pageUrl(path = ""): string {
  const clean = path.replace(/^\/+/, "").replace(/\/+$/, "");
  return clean ? `${SITE_URL}/${clean}` : SITE_URL;
}

/** Відносний canonical без кінцевого слеша ("/" для головної). */
export function canonicalPath(path = ""): string {
  const clean = path.replace(/^\/+/, "").replace(/\/+$/, "");
  return clean ? `/${clean}` : "/";
}

/** Абсолютний URL для зображення/файлу (у БД можуть бути відносні шляхи). */
export function absoluteUrl(url: string): string {
  if (/^https?:\/\//i.test(url)) return url;
  return `${SITE_URL}/${url.replace(/^\/+/, "")}`;
}

/**
 * Title без дубля назви магазину: layout додає " | SITE_NAME" через template,
 * тож якщо назва вже є в тексті (напр. metaTitle з БД) — віддаємо як absolute.
 */
export function pageTitle(title: string): string | { absolute: string } {
  return title.includes(SITE_NAME) ? { absolute: title } : title;
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
  laquo: "«", raquo: "»", ndash: "–", mdash: "—", hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“",
};

/** HTML → чистий текст для description у розмітці/фіді. */
export function htmlToPlainText(html: string | null | undefined, maxLength = 5000): string {
  if (!html) return "";
  const text = html
    .replace(/<(script|style|iframe)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>|<\/(p|div|li|h[1-6]|tr)>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, name) => NAMED_ENTITIES[name.toLowerCase()] ?? m)
    .replace(/\s+/g, " ")
    .trim();
  if (text.length <= maxLength) return text;
  return `${text.slice(0, maxLength - 1).trimEnd()}…`;
}

const YOUTUBE_ID_RE = /(?:youtube(?:-nocookie)?\.com\/(?:embed\/|watch\?(?:[^"'\s<>]*&(?:amp;)?)?v=)|youtu\.be\/)([A-Za-z0-9_-]{11})/g;

/** Унікальні YouTube ID з HTML у порядку появи. */
export function extractYouTubeIds(html: string | null | undefined): string[] {
  if (!html) return [];
  const ids = new Set<string>();
  for (const m of html.matchAll(YOUTUBE_ID_RE)) ids.add(m[1]);
  return [...ids];
}

/**
 * VideoObject для кожного відео з HTML, для якого є дані в YOUTUBE_VIDEOS.
 * Відео без uploadDate пропускаються (Google вимагає це поле, дату не вигадуємо).
 */
export function buildVideoObjectsJsonLd(html: string | null | undefined, fallbackDescription: string) {
  return extractYouTubeIds(html).flatMap((id) => {
    const meta = YOUTUBE_VIDEOS[id];
    if (!meta?.uploadDate) return [];
    return [{
      "@context": "https://schema.org",
      "@type": "VideoObject",
      name: meta.name,
      description: meta.description || fallbackDescription || meta.name,
      thumbnailUrl: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
      uploadDate: meta.uploadDate,
      embedUrl: `https://www.youtube.com/embed/${id}`,
      contentUrl: `https://www.youtube.com/watch?v=${id}`,
    }];
  });
}

export function buildWebSiteJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": WEBSITE_ID,
    name: ORG_NAME,
    alternateName: SITE_NAME,
    url: SITE_URL,
    inLanguage: "uk",
    publisher: { "@id": ORG_ID },
  };
}

export function buildOrganizationJsonLd(logoUrl?: string | null) {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": ORG_ID,
    name: ORG_NAME,
    alternateName: SITE_NAME,
    url: SITE_URL,
    ...(logoUrl ? { logo: absoluteUrl(logoUrl) } : {}),
    contactPoint: {
      "@type": "ContactPoint",
      telephone: CONTACT.phone,
      contactType: "customer service",
      availableLanguage: "Ukrainian",
    },
    sameAs: [
      SOCIAL.instagram,
      SOCIAL.youtube,
      SOCIAL.facebook,
      SOCIAL.tiktok,
    ],
  };
}

/** Посилання на організацію всередині інших сутностей (seller, publisher). */
function orgRef(logoUrl?: string | null) {
  return {
    "@type": "Organization",
    "@id": ORG_ID,
    name: ORG_NAME,
    url: SITE_URL,
    ...(logoUrl ? { logo: absoluteUrl(logoUrl) } : {}),
  };
}

/** Лише два стани: передзамовлення в магазині не використовується, тож preorder → OutOfStock. */
export function schemaAvailability(stockStatus: string): string {
  return stockStatus === "in_stock" ? "https://schema.org/InStock" : "https://schema.org/OutOfStock";
}

export interface ProductReviewsForJsonLd {
  averageRating: number;
  totalCount: number;
  reviews: { customerName: string; rating: number; text: string; date: Date }[];
}

export function buildProductJsonLd(product: {
  name: string;
  slug: string;
  description?: string | null;
  shortDescription?: string | null;
  price: number;
  compareAtPrice?: number | null;
  sku: string;
  stockStatus: string;
  images: { url: string; alt?: string | null }[];
  category?: { name: string } | null;
}, reviews?: ProductReviewsForJsonLd | null) {
  const url = pageUrl(product.slug);
  const description = htmlToPlainText(product.description) || htmlToPlainText(product.shortDescription);

  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    url,
    ...(description ? { description } : {}),
    sku: product.sku,
    image: product.images.map((img) => absoluteUrl(img.url)),
    brand: {
      "@type": "Brand",
      name: BRAND_NAME,
    },
    category: product.category?.name,
    offers: {
      "@type": "Offer",
      url,
      priceCurrency: "UAH",
      price: toHryvni(product.price),
      ...(product.compareAtPrice
        ? { priceValidUntil: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split("T")[0] }
        : {}),
      availability: schemaAvailability(product.stockStatus),
      itemCondition: "https://schema.org/NewCondition",
      seller: orgRef(),
    },
    // Тільки реальні опубліковані відгуки, які показуються на сторінці товару
    ...(reviews && reviews.totalCount > 0
      ? {
          aggregateRating: {
            "@type": "AggregateRating",
            ratingValue: reviews.averageRating,
            reviewCount: reviews.totalCount,
            bestRating: 5,
            worstRating: 1,
          },
          review: reviews.reviews.map((r) => ({
            "@type": "Review",
            author: { "@type": "Person", name: r.customerName },
            datePublished: r.date.toISOString().split("T")[0],
            reviewBody: r.text,
            reviewRating: { "@type": "Rating", ratingValue: r.rating, bestRating: 5, worstRating: 1 },
          })),
        }
      : {}),
  };
}

export function buildBlogPostingJsonLd(post: {
  title: string;
  slug: string;
  excerpt?: string | null;
  seoDescription?: string | null;
  content: string;
  coverImageUrl?: string | null;
  publishedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}, logoUrl?: string | null) {
  const url = pageUrl(`blog/${post.slug}`);
  const description = post.seoDescription || post.excerpt || htmlToPlainText(post.content, 300);

  return {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: post.title,
    ...(description ? { description } : {}),
    ...(post.coverImageUrl ? { image: [absoluteUrl(post.coverImageUrl)] } : {}),
    datePublished: (post.publishedAt || post.createdAt).toISOString(),
    dateModified: post.updatedAt.toISOString(),
    inLanguage: "uk",
    mainEntityOfPage: { "@type": "WebPage", "@id": url },
    url,
    author: {
      "@type": "Person",
      name: BRAND_NAME,
      url: pageUrl("pro-nas"),
    },
    publisher: orgRef(logoUrl),
  };
}

export function buildBreadcrumbJsonLd(
  items: { name: string; url: string }[]
) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: item.url,
    })),
  };
}

export function buildItemListJsonLd(
  items: { name: string; url: string }[]
) {
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      url: item.url,
    })),
  };
}
