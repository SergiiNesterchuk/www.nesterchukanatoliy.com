import { prisma } from "@/shared/db";
import { createLogger } from "@/shared/logger";
import { ValidationError, NotFoundError } from "@/shared/errors";
import { NovaPoshtaService } from "@/integrations/novaposhta/NovaPoshtaClient";
import type { AddressInput } from "@/validators/account.schema";

const logger = createLogger("AddressService");

export const MAX_ADDRESSES = 10;

/** ok — відділення працює; missing — Нова Пошта його більше не має; unknown — не вдалося перевірити. */
export type WarehouseCheck = "ok" | "missing" | "unknown";

export class AddressService {
  /** Перевірити, що відділення досі є в місті (дані НП кешуються на 2 години). */
  static async checkWarehouse(cityRef: string, warehouseRef: string): Promise<{ status: WarehouseCheck; name?: string }> {
    try {
      const warehouses = await NovaPoshtaService.getWarehouses(cityRef, "all");
      const found = warehouses.find((w) => w.Ref === warehouseRef);
      return found ? { status: "ok", name: found.Description } : { status: "missing" };
    } catch (e) {
      logger.warn("Warehouse check failed", { cityRef, warehouseRef, error: e instanceof Error ? e.message : String(e) });
      return { status: "unknown" };
    }
  }

  static async list(userId: string) {
    return prisma.address.findMany({
      where: { userId },
      orderBy: [{ isDefault: "desc" }, { updatedAt: "desc" }],
    });
  }

  /** Адреси з позначкою, чи працює збережене відділення. */
  static async listWithCheck(userId: string) {
    const addresses = await this.list(userId);
    return Promise.all(
      addresses.map(async (a) => ({
        ...a,
        warehouseCheck: a.deliveryMethod === "nova_poshta_branch" && a.warehouseRef
          ? (await this.checkWarehouse(a.cityRef, a.warehouseRef)).status
          : ("ok" as WarehouseCheck),
      }))
    );
  }

  private static async normalize(input: AddressInput, checkWarehouse = true) {
    const isBranch = input.deliveryMethod === "nova_poshta_branch";
    let warehouseName = input.warehouseName || null;
    if (isBranch && input.warehouseRef && checkWarehouse) {
      const check = await this.checkWarehouse(input.cityRef, input.warehouseRef);
      if (check.status === "missing") throw new ValidationError("Цього відділення більше немає. Оберіть інше.");
      if (check.name) warehouseName = check.name;
    }
    return {
      label: input.label || null,
      recipientFirstName: input.recipientFirstName,
      recipientLastName: input.recipientLastName,
      recipientPhone: input.recipientPhone,
      deliveryMethod: input.deliveryMethod,
      cityRef: input.cityRef,
      cityName: input.cityName,
      cityShort: input.cityShort || null,
      cityArea: input.cityArea || null,
      warehouseRef: isBranch ? input.warehouseRef || null : null,
      warehouseName: isBranch ? warehouseName : null,
      courierAddress: isBranch ? null : input.courierAddress || null,
    };
  }

  static async create(userId: string, input: AddressInput, options: { skipWarehouseCheck?: boolean } = {}) {
    const count = await prisma.address.count({ where: { userId } });
    if (count >= MAX_ADDRESSES) throw new ValidationError(`Можна зберегти до ${MAX_ADDRESSES} адрес`);

    const data = await this.normalize(input, !options.skipWarehouseCheck);
    const makeDefault = count === 0 || !!input.isDefault;

    return prisma.$transaction(async (tx) => {
      if (makeDefault) await tx.address.updateMany({ where: { userId }, data: { isDefault: false } });
      return tx.address.create({ data: { ...data, userId, isDefault: makeDefault } });
    });
  }

  static async update(userId: string, id: string, input: AddressInput) {
    const existing = await prisma.address.findFirst({ where: { id, userId } });
    if (!existing) throw new NotFoundError("Address", id);
    const data = await this.normalize(input);
    return prisma.$transaction(async (tx) => {
      if (input.isDefault) await tx.address.updateMany({ where: { userId }, data: { isDefault: false } });
      return tx.address.update({
        where: { id },
        data: { ...data, isDefault: input.isDefault ? true : existing.isDefault },
      });
    });
  }

  static async setDefault(userId: string, id: string) {
    const existing = await prisma.address.findFirst({ where: { id, userId } });
    if (!existing) throw new NotFoundError("Address", id);
    await prisma.$transaction([
      prisma.address.updateMany({ where: { userId }, data: { isDefault: false } }),
      prisma.address.update({ where: { id }, data: { isDefault: true } }),
    ]);
  }

  static async remove(userId: string, id: string) {
    const existing = await prisma.address.findFirst({ where: { id, userId } });
    if (!existing) throw new NotFoundError("Address", id);
    await prisma.address.delete({ where: { id } });
    // Основною стає найсвіжіша з решти
    if (existing.isDefault) {
      const next = await prisma.address.findFirst({ where: { userId }, orderBy: { updatedAt: "desc" } });
      if (next) await prisma.address.update({ where: { id: next.id }, data: { isDefault: true } });
    }
  }

  /**
   * Зберегти адресу з оформленого замовлення, якщо такої ще немає.
   * Відділення щойно обране зі списку НП, тому повторно не перевіряємо.
   */
  static async saveFromOrder(userId: string, input: AddressInput) {
    const duplicate = await prisma.address.findFirst({
      where: {
        userId,
        deliveryMethod: input.deliveryMethod,
        cityRef: input.cityRef,
        recipientPhone: input.recipientPhone,
        ...(input.deliveryMethod === "nova_poshta_branch"
          ? { warehouseRef: input.warehouseRef }
          : { courierAddress: input.courierAddress }),
      },
    });
    if (duplicate) return duplicate;
    return this.create(userId, input, { skipWarehouseCheck: true });
  }
}
