import type { Prisma } from "@prisma/client";
import { prisma } from "@/shared/db";
import { createLogger } from "@/shared/logger";
import { buildPlan } from "@/shared/garden/plan";
import { availability, getGardenCatalog } from "@/shared/garden/catalog";
import { appleSetTier, seasonDiscountRequirement, seasonLines } from "@/shared/garden/bundle";
import type { GardenPlanInput } from "@/validators/garden.schema";

const logger = createLogger("GardenService");

export class GardenService {
  /**
   * Пакетики, на які діє −5% «весь сезон одним замовленням»: сервер сам перераховує план
   * з каталогу (ціни, наявність, готові набори), браузеру не довіряємо.
   */
  static async seasonRequirement(input: GardenPlanInput): Promise<Record<string, number>> {
    const catalog = await getGardenCatalog();
    const plan = buildPlan(input.plants, { includePreHarvest: input.includePreHarvest, available: availability(catalog.preps) });
    return seasonDiscountRequirement(seasonLines(plan, catalog, appleSetTier(input.plants, plan)));
  }

  /** Зберегти план покупця на сезон (один на сезон: повторне збереження оновлює). */
  static async saveForUser(userId: string, input: GardenPlanInput) {
    const existing = await prisma.gardenPlan.findFirst({ where: { userId, season: input.season }, orderBy: { updatedAt: "desc" } });
    const data = { plants: input.plants as unknown as Prisma.InputJsonValue, includePreHarvest: input.includePreHarvest, season: input.season };
    return existing
      ? prisma.gardenPlan.update({ where: { id: existing.id }, data })
      : prisma.gardenPlan.create({ data: { ...data, userId } });
  }

  /** План прийшов із замовленням: покупцю, що увійшов, — у кабінет; інакше — за email, до входу. */
  static async saveFromOrder(input: GardenPlanInput, order: { id: string; customerEmail?: string | null }, userId?: string) {
    try {
      if (userId) return await GardenService.saveForUser(userId, input);
      return await prisma.gardenPlan.create({
        data: {
          orderId: order.id, email: order.customerEmail?.toLowerCase() || null, season: input.season,
          plants: input.plants as unknown as Prisma.InputJsonValue, includePreHarvest: input.includePreHarvest,
        },
      });
    } catch (e) {
      logger.warn("Garden plan not saved", { orderId: order.id, error: e instanceof Error ? e.message : String(e) });
    }
  }

  /** Плани, збережені без входу з тим самим email, переходять у кабінет покупця. */
  static async claimByEmail(userId: string, email: string) {
    await prisma.gardenPlan.updateMany({ where: { userId: null, email: email.toLowerCase() }, data: { userId } });
  }

  static async latestForUser(userId: string, email: string) {
    await GardenService.claimByEmail(userId, email);
    return prisma.gardenPlan.findFirst({ where: { userId }, orderBy: [{ season: "desc" }, { updatedAt: "desc" }] });
  }
}
