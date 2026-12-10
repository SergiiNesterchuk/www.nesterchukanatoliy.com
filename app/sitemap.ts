import type { MetadataRoute } from "next";
import { prisma } from "@/shared/db";
import { pageUrl } from "@/shared/seo";

export const dynamic = "force-dynamic";

// Службові адреси: у таблиці pages можуть бути записи з такими slug (меню/футер),
// але це не контентні сторінки — у sitemap їх не включаємо
const EXCLUDED_PAGE_SLUGS = new Set(["blog", "katalog", "order-status", "checkout", "cart", "account"]);

function latest(dates: Date[], fallback: Date): Date {
  return dates.length > 0 ? new Date(Math.max(...dates.map((d) => d.getTime()))) : fallback;
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  let products: { slug: string; updatedAt: Date }[] = [];
  let categories: { slug: string; updatedAt: Date }[] = [];
  let pages: { slug: string; updatedAt: Date }[] = [];
  let blogPosts: { slug: string; updatedAt: Date }[] = [];

  try {
    [products, categories, pages, blogPosts] = await Promise.all([
      prisma.product.findMany({ where: { isActive: true }, select: { slug: true, updatedAt: true } }),
      prisma.category.findMany({ where: { isActive: true }, select: { slug: true, updatedAt: true } }),
      prisma.page.findMany({ where: { isActive: true }, select: { slug: true, updatedAt: true } }),
      prisma.blogPost.findMany({ where: { isPublished: true }, select: { slug: true, updatedAt: true } }),
    ]);
  } catch { /* БД недоступна при build — повернути мінімальний sitemap */ }

  const now = new Date();
  const catalogUpdated = latest([...products, ...categories].map((x) => x.updatedAt), now);
  const contentPages = pages.filter((p) => !p.slug.startsWith("http") && !EXCLUDED_PAGE_SLUGS.has(p.slug.replace(/^\/+|\/+$/g, "")));

  return [
    { url: pageUrl(), lastModified: catalogUpdated, changeFrequency: "daily", priority: 1.0 },
    { url: pageUrl("katalog"), lastModified: catalogUpdated, changeFrequency: "daily", priority: 0.9 },
    ...categories.map((c) => ({
      url: pageUrl(c.slug),
      lastModified: c.updatedAt,
      changeFrequency: "daily" as const,
      priority: 0.8,
    })),
    ...products.map((p) => ({
      url: pageUrl(p.slug),
      lastModified: p.updatedAt,
      changeFrequency: "weekly" as const,
      priority: 0.7,
    })),
    ...contentPages.map((p) => ({
      url: pageUrl(p.slug),
      lastModified: p.updatedAt,
      changeFrequency: "monthly" as const,
      priority: 0.5,
    })),
    ...(blogPosts.length > 0 ? [
      { url: pageUrl("blog"), lastModified: latest(blogPosts.map((bp) => bp.updatedAt), now), changeFrequency: "weekly" as const, priority: 0.7 },
      ...blogPosts.map((bp) => ({
        url: pageUrl(`blog/${bp.slug}`),
        lastModified: bp.updatedAt,
        changeFrequency: "monthly" as const,
        priority: 0.6,
      })),
    ] : []),
  ];
}
