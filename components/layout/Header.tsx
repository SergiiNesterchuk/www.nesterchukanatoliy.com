import { TopBar } from "./TopBar";
import { Logo } from "./Logo";
import { Navigation } from "./Navigation";
import { MobileMenu } from "./MobileMenu";
import { CartIcon } from "@/components/cart/CartIcon";
import { CategoryService } from "@/services/CategoryService";
import { PageRepository } from "@/repositories/PageRepository";
import { prisma } from "@/shared/db";
import { SITE_NAME } from "@/shared/constants";
import { getAccountUser } from "@/shared/account";
import { splitFullName } from "@/shared/account-rules";
import { AccountMenu } from "./AccountMenu";

/** Ім'я покупця, що увійшов (для меню кабінету), або null. */
async function getAccountName(): Promise<string | null> {
  try {
    const account = await getAccountUser();
    if (!account) return null;
    const user = await prisma.user.findUnique({ where: { id: account.id }, select: { firstName: true, name: true } });
    return user?.firstName || splitFullName(user?.name || "").firstName || account.email.split("@")[0];
  } catch {
    return null;
  }
}

export async function Header() {
  let categories: Awaited<ReturnType<typeof CategoryService.getAll>> = [];
  let headerPages: { title: string; slug: string }[] = [];
  let mobilePages: { title: string; slug: string }[] = [];
  let logoUrl: string | null = null;
  let siteName = SITE_NAME;
  let showNameOnMobile = true;
  let mobileTitle = "";
  let phoneEnabled = true;
  let phoneText = "";
  let phoneNumber = "";
  let phoneLinkType = "viber";

  try {
    const [cats, navPages, mobPages, settingsList] = await Promise.all([
      CategoryService.getAll(),
      PageRepository.findForNav(),
      PageRepository.findForMobile(),
      prisma.settings.findMany({
        where: { key: { in: [
          "site_logo_url", "site_name", "site_mobile_title",
          "header_show_site_name_mobile",
          "topbar_phone", "topbar_phone_label", "topbar_phone_link_type", "topbar_show_phone",
        ] } },
      }),
    ]);
    categories = cats;
    headerPages = navPages;
    mobilePages = mobPages;

    for (const s of settingsList) {
      const v = s.value ?? "";
      switch (s.key) {
        case "site_logo_url": logoUrl = v || null; break;
        case "site_name": if (v) siteName = v; break;
        case "site_mobile_title": mobileTitle = v; break;
        case "header_show_site_name_mobile": showNameOnMobile = v !== "false"; break;
        case "topbar_phone": phoneNumber = v; break;
        case "topbar_phone_label": phoneText = v; break;
        case "topbar_phone_link_type": phoneLinkType = v || "viber"; break;
        case "topbar_show_phone": phoneEnabled = v !== "false"; break;
      }
    }
  } catch { /* DB unavailable */ }

  const accountName = await getAccountName();

  return (
    <header className="sticky top-0 z-30 bg-white">
      <TopBar />
      <div className="border-b">
        <div className="max-w-7xl mx-auto px-4 py-3 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 md:gap-6 min-w-0">
            <MobileMenu
              categories={categories}
              pages={mobilePages}
              siteName={siteName}
              phoneEnabled={phoneEnabled}
              phoneText={phoneText}
              phoneNumber={phoneNumber}
              phoneLinkType={phoneLinkType}
              accountName={accountName}
            />
            <Logo logoUrl={logoUrl} siteName={siteName} mobileTitle={mobileTitle} showNameOnMobile={showNameOnMobile} />
            <Navigation categories={categories} pages={headerPages} />
          </div>
          <div className="flex items-center gap-1">
            <AccountMenu name={accountName} />
            <CartIcon />
          </div>
        </div>
      </div>
    </header>
  );
}
