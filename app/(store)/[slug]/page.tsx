import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { Suspense } from "react";
import { CategoryRepository } from "@/repositories/CategoryRepository";
import { ProductRepository } from "@/repositories/ProductRepository";
import { PageRepository } from "@/repositories/PageRepository";
import { ProductService } from "@/services/ProductService";
import { CategoryService } from "@/services/CategoryService";
import { Breadcrumbs } from "@/components/ui/Breadcrumbs";
import { ProductGrid } from "@/components/catalog/ProductGrid";
import { SortingSelect } from "@/components/catalog/SortingSelect";
import { Layout1Classic } from "@/components/product-layouts/Layout1Classic";
import { Layout2Sticky } from "@/components/product-layouts/Layout2Sticky";
import { Layout3Editorial } from "@/components/product-layouts/Layout3Editorial";
import { Layout4Compact } from "@/components/product-layouts/Layout4Compact";
import { Layout5MobileAccordion } from "@/components/product-layouts/Layout5MobileAccordion";
import { JsonLd } from "@/components/seo/JsonLd";
import {
  buildBreadcrumbJsonLd,
  buildProductJsonLd,
  buildItemListJsonLd,
  buildVideoObjectsJsonLd,
  canonicalPath,
  htmlToPlainText,
  pageTitle,
  pageUrl,
} from "@/shared/seo";
import type { SortOption } from "@/shared/constants";

export const dynamic = "force-dynamic";

type SlugEntity =
  | { type: "category"; slug: string }
  | { type: "product"; slug: string }
  | { type: "page"; slug: string }
  | null;

async function resolveSlug(slug: string): Promise<SlugEntity> {
  try {
    // Check category first
    const category = await CategoryRepository.findBySlug(slug);
    if (category) return { type: "category", slug };

    // Check product
    const product = await ProductRepository.findBySlug(slug);
    if (product) return { type: "product", slug };

    // Check page
    const page = await PageRepository.findBySlug(slug);
    if (page) return { type: "page", slug };
  } catch (error) {
    console.error("Slug resolution failed:", slug, error instanceof Error ? error.message : error);
  }

  return null;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const entity = await resolveSlug(slug);

  if (!entity) return {};

  if (entity.type === "category") {
    const category = await CategoryService.getBySlug(slug);
    return {
      title: pageTitle(category.metaTitle || category.name),
      description: category.metaDesc || category.description || undefined,
      alternates: { canonical: canonicalPath(slug) },
    };
  }

  if (entity.type === "product") {
    const product = await ProductService.getBySlug(slug);
    const description = product.metaDesc || product.shortDescription || undefined;
    return {
      title: pageTitle(product.metaTitle || product.name),
      description,
      alternates: { canonical: canonicalPath(slug) },
      // og:type="product" Next не підтримує в openGraph.type — рендериться окремим <meta> у ProductView
      openGraph: {
        title: product.metaTitle || product.name,
        description,
        url: pageUrl(slug),
        images: product.images[0] ? [{ url: product.images[0].url }] : undefined,
      },
    };
  }

  if (entity.type === "page") {
    const page = await PageRepository.findBySlug(slug);
    if (!page) return {};
    return {
      title: pageTitle(page.metaTitle || page.title),
      description: page.metaDesc || undefined,
      alternates: { canonical: canonicalPath(slug) },
    };
  }

  return {};
}

export async function generateStaticParams() {
  if (!process.env.DATABASE_URL) return [];

  try {
    const [categories, products, pages] = await Promise.all([
      CategoryRepository.findAllSlugs(),
      ProductRepository.findAllSlugs(),
      PageRepository.findAll(),
    ]);

    return [
      ...categories.map((c) => ({ slug: c.slug })),
      ...products.map((p) => ({ slug: p.slug })),
      ...pages.map((p) => ({ slug: p.slug })),
    ];
  } catch {
    return [];
  }
}

export default async function SlugPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ sort?: string; page?: string }>;
}) {
  const { slug } = await params;
  const entity = await resolveSlug(slug);

  if (!entity) {
    // Check redirects before 404
    try {
      const { prisma } = await import("@/shared/db");
      const redirect = await prisma.redirect.findFirst({
        where: { fromPath: `/${slug}`, isActive: true },
      });
      if (redirect) {
        const { redirect: nextRedirect } = await import("next/navigation");
        nextRedirect(redirect.toPath);
      }
    } catch { /* */ }
    notFound();
  }

  if (entity.type === "category") {
    return <CategoryView slug={slug} searchParams={await searchParams} />;
  }

  if (entity.type === "product") {
    return <ProductView slug={slug} />;
  }

  if (entity.type === "page") {
    return <PageView slug={slug} />;
  }

  notFound();
}

// --- Category view ---
async function CategoryView({
  slug,
  searchParams,
}: {
  slug: string;
  searchParams: { sort?: string; page?: string };
}) {
  const category = await CategoryService.getBySlug(slug);
  const sort = (searchParams.sort || "popularity") as SortOption;
  const page = parseInt(searchParams.page || "1", 10);
  const { items: products } = await ProductService.getList({
    categorySlug: slug,
    sort,
    page,
  });

  return (
    <div className="max-w-7xl mx-auto px-4 py-6">
      <JsonLd
        data={buildBreadcrumbJsonLd([
          { name: "Головна", url: pageUrl() },
          { name: category.name, url: pageUrl(slug) },
        ])}
      />
      <JsonLd
        data={buildItemListJsonLd(
          products.map((p) => ({ name: p.name, url: pageUrl(p.slug) }))
        )}
      />

      <Breadcrumbs items={[{ label: category.name }]} />

      <div className="mt-4 flex items-center justify-between gap-4">
        <h1 className="text-2xl md:text-3xl font-bold text-gray-900">
          {category.name}
        </h1>
        <Suspense>
          <SortingSelect />
        </Suspense>
      </div>

      {category.description && (
        <p className="mt-2 text-gray-600 max-w-3xl">{category.description}</p>
      )}

      <div className="mt-6">
        <ProductGrid products={products} />
      </div>
    </div>
  );
}

// --- Product view ---
async function ProductView({ slug }: { slug: string }) {
  const product = await ProductService.getBySlug(slug);
  const reviews = await ProductService.getReviewsForJsonLd(product.id);
  const videos = buildVideoObjectsJsonLd(product.description, htmlToPlainText(product.shortDescription, 300) || product.name);

  // Get layout + delivery/payment text from settings
  let layout = "layout_2";
  let deliveryText = "";
  let paymentText = "";
  try {
    const { prisma } = await import("@/shared/db");
    const settings = await prisma.settings.findMany({
      where: { key: { in: ["product_page_layout", "product_delivery_text", "product_payment_text"] } },
    });
    for (const s of settings) {
      if (s.key === "product_page_layout" && s.value) layout = s.value;
      if (s.key === "product_delivery_text") deliveryText = s.value || "";
      if (s.key === "product_payment_text") paymentText = s.value || "";
    }
  } catch { /* fallback */ }

  // Fallback defaults if settings not configured yet
  if (!deliveryText) deliveryText = "<p>Доставка <strong>Новою Поштою</strong> по всій Україні. Термін: 1-3 робочих дні.</p>";
  if (!paymentText) paymentText = "<p>Оплата карткою онлайн або накладений платіж з авансом.</p>";

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const layouts: Record<string, React.FC<any>> = {
    layout_1: Layout1Classic,
    layout_2: Layout2Sticky,
    layout_3: Layout3Editorial,
    layout_4: Layout4Compact,
    layout_5: Layout5MobileAccordion,
  };

  const LayoutComponent = layouts[layout] || Layout2Sticky;

  return (
    <div className="max-w-7xl mx-auto px-4 py-6">
      <JsonLd
        data={buildBreadcrumbJsonLd([
          { name: "Головна", url: pageUrl() },
          { name: product.category.name, url: pageUrl(product.category.slug) },
          { name: product.name, url: pageUrl(product.slug) },
        ])}
      />
      <JsonLd data={buildProductJsonLd(product, reviews)} />
      {videos.map((v) => <JsonLd key={v.embedUrl} data={v} />)}
      {/* React 19 підіймає <meta> у <head> */}
      <meta property="og:type" content="product" />

      <Breadcrumbs
        items={[
          { label: product.category.name, href: `/${product.category.slug}/` },
          { label: product.name },
        ]}
      />

      <div className="mt-6">
        <LayoutComponent product={product} deliveryText={deliveryText} paymentText={paymentText} />
      </div>
    </div>
  );
}

// --- Page view ---
async function PageView({ slug }: { slug: string }) {
  const page = await PageRepository.findBySlug(slug);
  if (!page) notFound();

  return (
    <div className="max-w-4xl mx-auto px-4 py-6">
      <JsonLd
        data={buildBreadcrumbJsonLd([
          { name: "Головна", url: pageUrl() },
          { name: page.title, url: pageUrl(slug) },
        ])}
      />
      <Breadcrumbs items={[{ label: page.title }]} />

      <div
        className="mt-6 prose prose-sm md:prose-base max-w-none prose-headings:text-gray-900 prose-p:text-gray-600 prose-li:text-gray-600"
        dangerouslySetInnerHTML={{ __html: page.content }}
      />
    </div>
  );
}
