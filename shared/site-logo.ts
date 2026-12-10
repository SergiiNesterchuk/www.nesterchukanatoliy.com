import { cache } from "react";
import { prisma } from "@/shared/db";

/** Логотип з налаштувань брендингу (той самий, що в шапці). Кешується в межах запиту. */
export const getSiteLogoUrl = cache(async (): Promise<string | null> => {
  try {
    const setting = await prisma.settings.findUnique({ where: { key: "site_logo_url" } });
    return setting?.value || null;
  } catch {
    return null;
  }
});
