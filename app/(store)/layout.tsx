import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";
import { CartDrawer } from "@/components/cart/CartDrawer";
import { JsonLd } from "@/components/seo/JsonLd";
import { buildOrganizationJsonLd, buildWebSiteJsonLd } from "@/shared/seo";
import { getSiteLogoUrl } from "@/shared/site-logo";

// Force dynamic — Header/Footer read categories/pages/settings from DB
export const dynamic = "force-dynamic";

export default async function StoreLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const logoUrl = await getSiteLogoUrl();

  return (
    <>
      <JsonLd data={buildOrganizationJsonLd(logoUrl)} />
      <JsonLd data={buildWebSiteJsonLd()} />
      <Header />
      <main className="flex-1">{children}</main>
      <Footer />
      <CartDrawer />
    </>
  );
}
