import { prisma } from "@/shared/db";

/**
 * Автоповтор KeyCRM не чіпає замовлення, створені до релізу фонового повтору:
 * старі проблеми синхронізації розбираються вручну.
 */
const CRM_AUTO_RETRY_SINCE = new Date("2026-12-14T15:20:00Z");

export class OrderRepository {
  static async create(data: {
    orderNumber: string;
    customerName: string;
    customerPhone: string;
    customerEmail?: string;
    deliveryMethod: string;
    deliveryCity?: string;
    deliveryAddress?: string;
    deliveryBranchRef?: string;
    deliveryBranchName?: string;
    comment?: string;
    paymentMethod: string;
    subtotal: number;
    discountTotal?: number;
    deliveryCost?: number;
    total: number;
    idempotencyKey: string;
    utmSource?: string;
    utmMedium?: string;
    utmCampaign?: string;
    utmTerm?: string;
    utmContent?: string;
    userId?: string;
    recipientName?: string;
    recipientPhone?: string;
    items: Array<{
      productId: string;
      name: string;
      sku: string;
      price: number;
      quantity: number;
      lineTotal: number;
      imageUrl?: string;
    }>;
  }) {
    const { items, ...orderData } = data;
    return prisma.order.create({
      data: {
        ...orderData,
        items: { create: items },
      },
      include: { items: true },
    });
  }

  static async findByIdempotencyKey(key: string) {
    return prisma.order.findUnique({
      where: { idempotencyKey: key },
      include: { items: true },
    });
  }

  static async findById(id: string) {
    return prisma.order.findUnique({
      where: { id },
      include: { items: true, payments: true },
    });
  }

  static async findByOrderNumber(orderNumber: string) {
    return prisma.order.findUnique({
      where: { orderNumber },
      include: { items: true },
    });
  }

  static async updatePaymentStatus(
    id: string,
    data: {
      paymentStatus: string;
      paymentProvider?: string;
      externalPaymentId?: string;
      status?: string;
    }
  ) {
    return prisma.order.update({
      where: { id },
      data,
    });
  }

  static async updateKeycrmSync(
    id: string,
    data: {
      keycrmOrderId?: string;
      keycrmBuyerId?: string;
      keycrmPaymentId?: string;
      keycrmSyncStatus: string;
      keycrmSyncError?: string | null;
      keycrmSyncRetries?: { increment: number };
    }
  ) {
    return prisma.order.update({
      where: { id },
      // Нова спроба синхронізації скидає ручну позначку "вирішено" — свіжа помилка знову буде видна
      data: { ...data, keycrmSyncResolvedAt: null },
    });
  }

  /**
   * Кандидати на автоматичний повтор синхронізації KeyCRM: свіжі (до windowDays діб, але не раніше
   * CRM_AUTO_RETRY_SINCE) замовлення
   * з помилкою, завислі в pending/creating або «синхронізовані» з попередженням.
   * Паузу між спробами і окремі ліміти для оплачених/неоплачених відфільтровує KeyCRMService.processPendingSyncs.
   */
  static async findPendingSync(maxRetries: number, windowDays = 2) {
    const now = Date.now();
    return prisma.order.findMany({
      where: {
        createdAt: { gte: new Date(Math.max(now - windowDays * 24 * 60 * 60 * 1000, CRM_AUTO_RETRY_SINCE.getTime())) },
        keycrmSyncResolvedAt: null,
        keycrmSyncRetries: { lt: maxRetries },
        OR: [
          { keycrmSyncStatus: "failed" },
          { keycrmSyncStatus: "pending", updatedAt: { lt: new Date(now - 2 * 60 * 1000) } },
          { keycrmSyncStatus: "creating", updatedAt: { lt: new Date(now - 2 * 60 * 1000) } },
          { keycrmSyncStatus: "synced", keycrmSyncError: { not: null } },
        ],
      },
      orderBy: { updatedAt: "asc" },
      take: 100,
    });
  }

  /** Час останнього запиту в KeyCRM щодо кожного замовлення (= остання спроба синхронізації). */
  static async lastKeycrmAttempts(orderIds: string[], sinceDays = 8): Promise<Map<string, Date>> {
    if (orderIds.length === 0) return new Map();
    const rows = await prisma.integrationLog.groupBy({
      by: ["entityId"],
      where: {
        integration: "keycrm",
        direction: "outbound",
        entityId: { in: orderIds },
        createdAt: { gte: new Date(Date.now() - sinceDays * 24 * 60 * 60 * 1000) },
      },
      _max: { createdAt: true },
    });
    return new Map(rows.filter((r) => r.entityId && r._max.createdAt).map((r) => [r.entityId!, r._max.createdAt!]));
  }

  static async findMany(options: { page?: number; limit?: number; status?: string }) {
    const { page = 1, limit = 20, status } = options;
    const skip = (page - 1) * limit;

    const where = status ? { status } : {};

    const [items, total] = await Promise.all([
      prisma.order.findMany({
        where,
        include: { items: true },
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
      prisma.order.count({ where }),
    ]);

    return { items, total, page, pages: Math.ceil(total / limit) };
  }
}
