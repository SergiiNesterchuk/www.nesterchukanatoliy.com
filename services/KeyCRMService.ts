import { AsyncLocalStorage } from "node:async_hooks";
import { KeyCRMClient } from "@/integrations/keycrm/KeyCRMClient";
import { KeyCRMMapper } from "@/integrations/keycrm/KeyCRMMapper";
import type { KeyCRMOrderResponse, KeyCRMBuyerResponse } from "@/integrations/keycrm/types";
import { OrderRepository } from "@/repositories/OrderRepository";
import { RetryableSyncError, FatalSyncError, IntegrationError } from "@/shared/errors";
import { createLogger } from "@/shared/logger";
import { prisma } from "@/shared/db";
import { notifyCrmSyncFailed } from "@/services/AlertService";
import {
  MAX_PAYMENT_SYNC_RETRIES, PAYMENT_RETRY_WINDOW_DAYS, SITE_PAID_STATUSES,
  decidePaymentWrite, expectedPaidUAH, isRetryDue, summarizeKeycrmPayments,
} from "@/shared/payment-crm-rules";

const logger = createLogger("KeyCRMService");

/** Скільки автоматичних спроб синхронізації, після яких — сповіщення в Telegram. */
export const MAX_SYNC_RETRIES = 8;
/** Блокування створення: інший процес не створює замовлення в KeyCRM, доки це не мине. */
const CREATE_LOCK_MS = 2 * 60 * 1000;
const CANCELED_PAYMENT_STATUSES = ["canceled", "cancelled"];

type KeyCRMPayment = { id: number; status: string; amount?: number; payment_method_id?: number; payment_method?: string; description?: string | null };
type KeyCRMOrderWithPayments = { payments?: KeyCRMPayment[]; status_group_id?: number | null };

/** Префікс помилки, коли сайт свідомо не пише в KeyCRM і чекає людину (автоповтори зупинено). */
export const MANUAL_ACTION_PREFIX = "Потрібна ручна дія:";

/**
 * Одна синхронізація оплати на замовлення за раз (колбек WayForPay, автоповтор і звірка можуть збігтись):
 * інакше два процеси побачать «оплати немає» і обидва її додадуть.
 */
const paymentSyncLocks = new Map<string, Promise<unknown>>();
/** Які замки тримає поточний ланцюжок викликів (createOrder → синхронізація оплати не має чекати сама на себе). */
const heldPaymentLocks = new AsyncLocalStorage<Set<string>>();
async function withPaymentLock<T>(orderId: string, fn: () => Promise<T>): Promise<T> {
  const held = heldPaymentLocks.getStore();
  if (held?.has(orderId)) return fn();
  const previous = paymentSyncLocks.get(orderId) ?? Promise.resolve();
  const run = previous.catch(() => {}).then(() => heldPaymentLocks.run(new Set([...(held || []), orderId]), fn));
  paymentSyncLocks.set(orderId, run);
  try {
    return await run;
  } finally {
    if (paymentSyncLocks.get(orderId) === run) paymentSyncLocks.delete(orderId);
  }
}

export class KeyCRMService {
  private client: KeyCRMClient;
  private sourceId: number;

  constructor() {
    this.client = new KeyCRMClient();
    this.sourceId = parseInt(process.env.KEYCRM_SOURCE_ID || "6", 10);
  }

  async findOrCreateBuyer(phone: string, name: string, email?: string): Promise<KeyCRMBuyerResponse | null> {
    try {
      // Search existing buyer by phone
      const buyers = await this.client.request<{ data: KeyCRMBuyerResponse[] }>(
        "GET",
        `/buyer?filter[phone]=${encodeURIComponent(phone)}`,
        undefined,
        "buyer",
        phone
      );

      if (buyers.data && buyers.data.length > 0) {
        return buyers.data[0];
      }

      // Create new buyer
      const newBuyer = await this.client.request<KeyCRMBuyerResponse>(
        "POST",
        "/buyer",
        { full_name: name, phone, email },
        "buyer"
      );

      return newBuyer;
    } catch (error) {
      logger.warn("Failed to find/create buyer in KeyCRM", {
        phone,
        error: error instanceof Error ? error.message : String(error),
      });
      return null;
    }
  }

  /**
   * GET замовлення з оплатами. KeyCRM інколи віддає 404 протягом кількох секунд після POST /order
   * (запис ще не доступний для читання), тож на 404 перепитуємо з наростаючою паузою (~19 с сумарно).
   */
  private async getOrderWithPayments(keycrmOrderId: string | number, orderId: string): Promise<KeyCRMOrderWithPayments> {
    const delaysMs = [1000, 2000, 3000, 5000, 8000];
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.client.request<KeyCRMOrderWithPayments>(
          "GET",
          `/order/${keycrmOrderId}?include=payments`,
          undefined, "order", orderId
        );
      } catch (e) {
        if (!isNotFound(e) || attempt >= delaysMs.length) throw e;
        logger.info("KeyCRM ще не віддає замовлення, повтор", {
          orderId, keycrmOrderId, attempt: attempt + 1, delayMs: delaysMs[attempt],
        });
        await sleep(delaysMs[attempt]);
      }
    }
  }

  /** Активні (не скасовані) оплати — скасовані KeyCRM не дозволяє оновлювати. */
  private activePayments(payments: KeyCRMPayment[] | undefined): KeyCRMPayment[] {
    return (payments || []).filter((p) => !CANCELED_PAYMENT_STATUSES.includes(p.status));
  }

  /** Перевірити, що в KeyCRM є оплачена оплата; інакше помилка (піде на повтор). */
  private async verifyPaid(keycrmOrderId: string, orderId: string): Promise<void> {
    const verify = await this.getOrderWithPayments(keycrmOrderId, orderId);
    const paid = this.activePayments(verify.payments).filter((p) => p.status === "paid");
    logger.info("KeyCRM: верифікація оплати", { orderId, keycrmOrderId, paidCount: paid.length });
    if (paid.length === 0) {
      throw new Error("Верифікація: оплачену оплату в KeyCRM не знайдено");
    }
  }

  /**
   * Переконатись, що в замовленні KeyCRM є оплата (для щойно створеного або при повторі).
   * Якщо POST /order проігнорував payments — прикріпити вручну.
   */
  private async ensureOrderPayment(orderId: string, keycrmOrderId: string): Promise<string | undefined> {
    const order = await OrderRepository.findById(orderId);
    if (!order) throw new FatalSyncError(`Order not found: ${orderId}`);
    const orderNum = order.publicOrderNumber || order.orderNumber;

    const fullOrder = await this.getOrderWithPayments(keycrmOrderId, orderId);
    const payments = this.activePayments(fullOrder.payments);

    logger.info("ensureOrderPayment: KeyCRM payments", {
      orderId, orderNumber: orderNum, keycrmOrderId,
      payments: payments.map((p) => ({ id: p.id, status: p.status, payment_method_id: p.payment_method_id })),
    });

    if (payments.length > 0) return String(payments[0].id);

    const methodId = KeyCRMMapper.getPaymentMethodId(order.paymentMethod, order.paymentPurpose);
    const isCodPrepay = order.paymentPurpose === "cod_prepayment";
    const amountUAH = isCodPrepay && order.prepaymentAmount
      ? Number(order.prepaymentAmount) / 100
      : Number(order.total) / 100;
    const isPaid = order.paymentStatus === "paid" || order.paymentStatus === "partial_paid";
    const attachPayload = {
      payment_method_id: methodId,
      amount: amountUAH,
      status: isPaid ? "paid" : "not_paid",
      description: isPaid && order.externalPaymentId
        ? `WayForPay: ${order.externalPaymentId}. Замовлення сайту: ${orderNum}`
        : `WayForPay інвойс. Замовлення сайту: ${orderNum}`,
    };

    logger.info("ensureOrderPayment: attaching payment manually (POST /order ignored payments)", {
      orderId, orderNumber: orderNum, payload: attachPayload,
    });

    const attachResult = await this.client.request<{ id?: number }>(
      "POST",
      `/order/${keycrmOrderId}/payment`,
      attachPayload, "order", orderId
    );
    return attachResult?.id ? String(attachResult.id) : undefined;
  }

  async createOrder(orderId: string): Promise<void> {
    const order = await OrderRepository.findById(orderId);
    if (!order) {
      throw new FatalSyncError(`Order not found: ${orderId}`);
    }

    // Idempotency: замовлення вже в KeyCRM — лише довести оплату, якщо минулого разу не вдалось
    if (order.keycrmOrderId) {
      if (order.keycrmSyncStatus === "synced" && !order.keycrmSyncError) {
        logger.info("Order already synced to KeyCRM", { orderId, keycrmOrderId: order.keycrmOrderId });
        return;
      }
      await this.finishPaymentSync(orderId, order.keycrmOrderId);
      return;
    }

    // Блокування: лише один процес створює замовлення в KeyCRM (checkout vs WayForPay callback vs повтор)
    const claimed = await prisma.order.updateMany({
      where: {
        id: orderId,
        keycrmOrderId: null,
        OR: [
          { keycrmSyncStatus: { not: "creating" } },
          { updatedAt: { lt: new Date(Date.now() - CREATE_LOCK_MS) } },
        ],
      },
      data: { keycrmSyncStatus: "creating", keycrmSyncResolvedAt: null },
    });
    if (claimed.count === 0) {
      logger.info("createOrder: замовлення вже створюється іншим процесом, пропуск", { orderId });
      return;
    }

    const orderNum = order.publicOrderNumber || order.orderNumber;
    let keycrmOrder: KeyCRMOrderResponse;
    try {
      const keycrmPayload = KeyCRMMapper.mapOrderToKeycrm(order, this.sourceId);

      logger.info("createOrder: payload payments", {
        orderId, orderNumber: orderNum,
        localPaymentStatus: order.paymentStatus,
        localPaymentMethod: order.paymentMethod,
        paymentsInPayload: keycrmPayload.payments?.length || 0,
        paymentDetails: keycrmPayload.payments?.map((p) => ({
          payment_method_id: p.payment_method_id,
          payment_method: p.payment_method,
          amount: p.amount,
          status: p.status,
        })),
      });

      keycrmOrder = await this.client.request<KeyCRMOrderResponse>(
        "POST",
        "/order",
        keycrmPayload,
        "order",
        orderId
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const details = error instanceof IntegrationError ? error.details : undefined;
      const isRetryable = (details as Record<string, unknown>)?.isRetryable !== false;

      await OrderRepository.updateKeycrmSync(orderId, {
        keycrmSyncStatus: "failed",
        keycrmSyncError: message.substring(0, 500),
        keycrmSyncRetries: { increment: 1 },
      });

      logger.error("KeyCRM sync failed", {
        orderId,
        isRetryable,
        error: message.substring(0, 300),
      });

      if (isRetryable) {
        throw new RetryableSyncError(`Failed to sync order ${orderId}: ${message}`);
      } else {
        throw new FatalSyncError(`Non-retryable sync error for ${orderId}: ${message}`);
      }
    }

    // Зберегти ID одразу: вебхуки KeyCRM і колбек оплати мають знаходити замовлення,
    // а повторна спроба не повинна створити дубль.
    await OrderRepository.updateKeycrmSync(orderId, {
      keycrmOrderId: String(keycrmOrder.id),
      keycrmBuyerId: String(keycrmOrder.buyer_id),
      keycrmSyncStatus: "creating",
    });
    logger.info("Order created in KeyCRM", { orderId, orderNumber: orderNum, keycrmOrderId: keycrmOrder.id });

    await this.finishPaymentSync(orderId, String(keycrmOrder.id));
  }

  /**
   * Після створення (або при повторі) — переконатись, що оплата в KeyCRM є.
   * Якщо поки замовлення створювалось клієнт уже оплатив — синхронізувати оплату.
   */
  private async finishPaymentSync(orderId: string, keycrmOrderId: string): Promise<void> {
    try {
      const keycrmPaymentId = await this.ensureOrderPayment(orderId, keycrmOrderId);
      await OrderRepository.updateKeycrmSync(orderId, {
        keycrmPaymentId,
        keycrmSyncStatus: "synced",
        keycrmSyncError: null,
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      logger.warn("finishPaymentSync: could not fetch/attach payments", { orderId, error: msg });
      await OrderRepository.updateKeycrmSync(orderId, {
        keycrmSyncStatus: "failed",
        keycrmSyncError: `Замовлення є в KeyCRM (#${keycrmOrderId}), але оплату не перевірено/не прикріплено: ${msg}`.substring(0, 500),
        keycrmSyncRetries: { increment: 1 },
      });
      return;
    }

    // Колбек оплати міг прийти, поки замовлення створювалось (він у цей час пропускає синхронізацію)
    const fresh = await OrderRepository.findById(orderId);
    if (fresh && ["paid", "partial_paid"].includes(fresh.paymentStatus)) {
      if (fresh.paymentPurpose === "cod_prepayment") {
        await this.syncCodPrepaymentToKeyCRM(orderId);
      } else {
        await this.syncPaymentToKeyCRM(orderId);
      }
    }
  }

  /** Замовлення зараз створюється в KeyCRM іншим процесом (свіже блокування). */
  private isBeingCreated(order: { keycrmSyncStatus: string; updatedAt: Date }): boolean {
    return order.keycrmSyncStatus === "creating"
      && Date.now() - new Date(order.updatedAt).getTime() < CREATE_LOCK_MS;
  }

  /**
   * Централізована функція синхронізації оплати з KeyCRM.
   * Обробляє всі сценарії: нове замовлення, існуюче без оплати,
   * існуюче з not_paid оплатою, вже оплачене (idempotency).
   */
  async syncPaymentToKeyCRM(orderId: string): Promise<void> {
    return withPaymentLock(orderId, () => this.syncPaymentToKeyCRMUnlocked(orderId));
  }

  /**
   * Сайт не пише оплату в KeyCRM, якщо це небезпечно (замовлення там скасоване або нашу оплату скасували):
   * зупиняємо автоповтори і кличемо людину. Повертає true, якщо писати не можна.
   */
  private async stopForManualAction(
    order: { id: string; total: number; prepaymentAmount: number | null; paymentPurpose: string | null; paymentStatus: string; externalPaymentId: string | null },
    keycrmOrderId: string,
    keycrmOrder: KeyCRMOrderWithPayments
  ): Promise<boolean> {
    const decision = decidePaymentWrite(summarizeKeycrmPayments(keycrmOrder, order.externalPaymentId), expectedPaidUAH(order));
    if (decision.action !== "manual") return false;
    logger.warn("Оплату в KeyCRM не дописуємо — потрібна людина", { orderId: order.id, keycrmOrderId, reason: decision.reason });
    await OrderRepository.updateKeycrmSync(order.id, {
      keycrmSyncStatus: "failed",
      keycrmSyncError: `${MANUAL_ACTION_PREFIX} ${decision.reason} (KeyCRM #${keycrmOrderId})`.substring(0, 500),
    });
    await prisma.order.update({ where: { id: order.id }, data: { keycrmSyncRetries: MAX_PAYMENT_SYNC_RETRIES } });
    const { notifyPaidOrderCrmProblem } = await import("@/services/PaymentCrmAlert");
    await notifyPaidOrderCrmProblem(order.id, { kind: "manual", reason: decision.reason });
    return true;
  }

  private async syncPaymentToKeyCRMUnlocked(orderId: string): Promise<void> {
    const order = await OrderRepository.findById(orderId);
    if (!order) {
      logger.error("syncPaymentToKeyCRM: замовлення не знайдено", { orderId });
      return;
    }

    const orderNum = order.publicOrderNumber || order.orderNumber;

    // Замовлення саме створюється — той процес сам синхронізує оплату після створення
    if (this.isBeingCreated(order)) {
      logger.info("syncPaymentToKeyCRM: замовлення створюється, оплату синхронізує createOrder", { orderId, orderNumber: orderNum });
      return;
    }

    // Case A: замовлення ще не в KeyCRM → створити з оплатою
    if (!order.keycrmOrderId) {
      logger.info("syncPaymentToKeyCRM: створюємо замовлення в KeyCRM з оплатою", {
        orderId, orderNumber: orderNum, action: "createOrder",
      });
      await this.createOrder(orderId);
      return;
    }
    const keycrmOrderId = order.keycrmOrderId;

    // Визначити правильний payment_method_id і суму
    const isCodPrepayment = order.paymentPurpose === "cod_prepayment";
    const paymentMethodId = KeyCRMMapper.getPaymentMethodId(order.paymentMethod, order.paymentPurpose);
    const amountUAH = isCodPrepayment && order.prepaymentAmount
      ? order.prepaymentAmount / 100
      : order.total / 100;
    const txDescription = order.externalPaymentId
      ? `WayForPay: ${order.externalPaymentId}. Замовлення сайту: ${orderNum}`
      : isCodPrepayment
        ? `WayForPay аванс. Замовлення сайту: ${orderNum}`
        : `Оплата карткою. Замовлення сайту: ${orderNum}`;

    logger.info("syncPaymentToKeyCRM: payment details", {
      orderId, orderNumber: orderNum, paymentMethodId, amountUAH,
      isCodPrepayment, paymentPurpose: order.paymentPurpose,
      action: "resolving",
    });

    try {
      // Якщо KeyCRM не віддає замовлення — не прикріплюємо оплату наосліп (теж буде 404), а йдемо на повтор
      const keycrmOrder = await this.getOrderWithPayments(keycrmOrderId, orderId);
      const payments = this.activePayments(keycrmOrder.payments);

      // Замовлення скасоване в KeyCRM або нашу оплату там скасували — не пишемо, кличемо людину
      if (!payments.some((p) => p.status === "paid") && await this.stopForManualAction(order, keycrmOrderId, keycrmOrder)) return;

      // Case D: вже є paid оплата → пропуск
      const paidPayment = payments.find((p) => p.status === "paid");
      if (paidPayment) {
        logger.info("syncPaymentToKeyCRM: оплата вже paid в KeyCRM, пропуск", {
          orderId, orderNumber: orderNum, keycrmPaymentId: paidPayment.id, action: "skip",
        });
        await OrderRepository.updateKeycrmSync(orderId, {
          keycrmPaymentId: String(paidPayment.id),
          keycrmSyncStatus: "synced",
          keycrmSyncError: null,
        });
        return;
      }

      // Шукаємо існуючу оплату: спочатку по keycrmPaymentId, потім будь-яку not_paid (скасовані відкинуто)
      const targetPayment = (order.keycrmPaymentId
        ? payments.find((p) => String(p.id) === order.keycrmPaymentId)
        : undefined) || payments.find((p) => p.status === "not_paid");

      let keycrmPaymentId: string | undefined;

      if (targetPayment) {
        // Case C: є not_paid оплата → оновити на paid
        const updatePayload = {
          status: "paid",
          payment_method_id: paymentMethodId,
          description: txDescription,
        };

        logger.info("syncPaymentToKeyCRM: оновлюємо not_paid → paid", {
          orderId, orderNumber: orderNum, keycrmPaymentId: targetPayment.id,
          oldStatus: targetPayment.status, paymentMethodId, action: "updatePayment",
          payload: updatePayload,
        });

        await this.client.request(
          "PUT",
          `/order/${keycrmOrderId}/payment/${targetPayment.id}`,
          updatePayload,
          "order", orderId
        );
        keycrmPaymentId = String(targetPayment.id);
      } else {
        // Case B: замовлення в KeyCRM, активної оплати немає → прикріпити нову
        const attachPayload = {
          payment_method_id: paymentMethodId,
          amount: amountUAH,
          status: "paid",
          description: txDescription,
        };

        logger.info("syncPaymentToKeyCRM: прикріплюємо нову оплату", {
          orderId, orderNumber: orderNum, keycrmOrderId,
          action: "attachPayment", payload: attachPayload,
        });

        const result = await this.client.request<{ id?: number }>(
          "POST",
          `/order/${keycrmOrderId}/payment`,
          attachPayload,
          "order", orderId
        );
        keycrmPaymentId = result?.id ? String(result.id) : undefined;
      }

      await this.verifyPaid(keycrmOrderId, orderId);

      await OrderRepository.updateKeycrmSync(orderId, {
        keycrmPaymentId,
        keycrmSyncStatus: "synced",
        keycrmSyncError: null,
      });
      logger.info("syncPaymentToKeyCRM: оплату синхронізовано", {
        orderId, orderNumber: orderNum, keycrmOrderId, keycrmPaymentId, paymentMethodId, amountUAH,
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      logger.error("syncPaymentToKeyCRM: не вдалося синхронізувати оплату", {
        orderId, keycrmOrderId, error: msg,
      });
      // Позначити для retry
      await OrderRepository.updateKeycrmSync(orderId, {
        keycrmSyncStatus: "failed",
        keycrmSyncError: `Payment sync: ${msg.substring(0, 400)}`,
        keycrmSyncRetries: { increment: 1 },
      });
    }
  }

  /**
   * Спеціальна синхронізація COD prepayment: гарантує що KeyCRM має
   * payment ID 12 (prepayment paid) + payment ID 17 (remainder not_paid).
   */
  async syncCodPrepaymentToKeyCRM(orderId: string): Promise<void> {
    const order = await OrderRepository.findById(orderId);
    if (!order || !order.keycrmOrderId || this.isBeingCreated(order)) {
      // Якщо order ще не в KeyCRM (або саме створюється) — через загальний flow
      return this.syncPaymentToKeyCRM(orderId);
    }
    return withPaymentLock(orderId, () => this.syncCodPrepaymentUnlocked(orderId));
  }

  private async syncCodPrepaymentUnlocked(orderId: string): Promise<void> {
    const order = await OrderRepository.findById(orderId);
    if (!order || !order.keycrmOrderId) return;

    const orderNum = order.publicOrderNumber || order.orderNumber;
    const prepaymentUAH = (order.prepaymentAmount || 0) / 100;
    const remainderUAH = (order.total - (order.prepaymentAmount || 0)) / 100;
    const prepaymentMethodId = KeyCRMMapper.getPaymentMethodId(order.paymentMethod, "cod_prepayment");
    const codMethodId = parseInt(process.env.KEYCRM_PAYMENT_METHOD_COD_ID || "17", 10);

    logger.info("syncCodPrepayment: початок", {
      orderId, orderNumber: orderNum, prepaymentUAH, remainderUAH,
      prepaymentMethodId, codMethodId,
      paymentStatus: order.paymentStatus, keycrmOrderId: order.keycrmOrderId,
    });

    try {
      // Отримати поточні payments з KeyCRM
      const keycrmOrder = await this.getOrderWithPayments(order.keycrmOrderId, orderId);

      const payments = this.activePayments(keycrmOrder.payments);
      const prepaymentAlreadyPaid = payments.some((p) => p.payment_method_id === prepaymentMethodId && p.status === "paid");
      if (SITE_PAID_STATUSES.includes(order.paymentStatus) && !prepaymentAlreadyPaid
        && await this.stopForManualAction(order, order.keycrmOrderId, keycrmOrder)) return;
      const existingPrepayment = payments.find((p) => p.payment_method_id === prepaymentMethodId);
      const existingRemainder = payments.find((p) => p.payment_method_id === codMethodId);

      // 1. Prepayment payment (ID 12)
      const prepaymentPaid = order.paymentStatus === "partial_paid" || order.paymentStatus === "paid";

      if (existingPrepayment) {
        // Оновити статус якщо потрібно
        if (prepaymentPaid && existingPrepayment.status !== "paid") {
          await this.client.request("PUT",
            `/order/${order.keycrmOrderId}/payment/${existingPrepayment.id}`,
            {
              payment_method_id: prepaymentMethodId,
              status: "paid",
              description: order.externalPaymentId
                ? `WayForPay аванс ${prepaymentUAH} грн. WayForPay: ${order.externalPaymentId}. Замовлення сайту: ${orderNum}`
                : `WayForPay аванс ${prepaymentUAH} грн. Замовлення сайту: ${orderNum}`,
            },
            "order", orderId
          );
          logger.info("syncCodPrepayment: prepayment updated → paid", { orderId, paymentId: existingPrepayment.id });
        }
        // Зберегти keycrmPaymentId
        if (!order.keycrmPaymentId) {
          await prisma.order.update({ where: { id: orderId }, data: { keycrmPaymentId: String(existingPrepayment.id) } });
        }
      } else {
        // Створити prepayment payment
        const result = await this.client.request<{ id?: number }>("POST",
          `/order/${order.keycrmOrderId}/payment`,
          {
            payment_method_id: prepaymentMethodId,
            amount: prepaymentUAH,
            status: prepaymentPaid ? "paid" : "not_paid",
            description: order.externalPaymentId
              ? `WayForPay аванс ${prepaymentUAH} грн. WayForPay: ${order.externalPaymentId}. Замовлення сайту: ${orderNum}`
              : `WayForPay аванс. Замовлення сайту: ${orderNum}`,
          },
          "order", orderId
        );
        if (result?.id) {
          await prisma.order.update({ where: { id: orderId }, data: { keycrmPaymentId: String(result.id) } });
        }
        logger.info("syncCodPrepayment: prepayment created", { orderId, paymentId: result?.id, status: prepaymentPaid ? "paid" : "not_paid" });
      }

      // 2. Remainder payment (ID 17) — тільки якщо залишок > 0
      if (remainderUAH > 0 && !existingRemainder) {
        await this.client.request("POST",
          `/order/${order.keycrmOrderId}/payment`,
          {
            payment_method_id: codMethodId,
            amount: remainderUAH,
            status: "not_paid",
            description: `Накладений платіж з Нової Пошти ${remainderUAH} грн. Замовлення сайту: ${orderNum}`,
          },
          "order", orderId
        );
        logger.info("syncCodPrepayment: remainder created", { orderId, amount: remainderUAH });
      }

      // Верифікація
      if (prepaymentPaid) await this.verifyPaid(order.keycrmOrderId, orderId);

      await OrderRepository.updateKeycrmSync(orderId, { keycrmSyncStatus: "synced", keycrmSyncError: null });
      logger.info("syncCodPrepayment: завершено", { orderId, orderNumber: orderNum });
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      logger.error("syncCodPrepayment: помилка", { orderId, error: msg });
      await OrderRepository.updateKeycrmSync(orderId, {
        keycrmSyncStatus: "failed",
        keycrmSyncError: `COD prepayment sync: ${msg.substring(0, 400)}`,
        keycrmSyncRetries: { increment: 1 },
      });
    }
  }

  /** @deprecated Використовуйте syncPaymentToKeyCRM замість attachPayment */
  async attachPayment(orderId: string): Promise<void> {
    return this.syncPaymentToKeyCRM(orderId);
  }

  /**
   * Sync payment refund/cancellation to KeyCRM.
   * Updates existing payment record or adds refund comment.
   */
  async syncPaymentRefund(orderId: string): Promise<void> {
    const order = await OrderRepository.findById(orderId);
    if (!order || !order.keycrmOrderId) return;

    // Idempotency: if already synced with final refund/failed status, skip
    if (order.keycrmSyncStatus === "synced" && ["refunded", "cancelled", "prepayment_failed"].includes(order.paymentStatus)) {
      logger.info("Refund already synced, skipping", { orderId });
      return;
    }

    // Determine refund amount: prepayment amount for COD, full total for card
    const isCodPrepayment = order.paymentPurpose === "cod_prepayment";
    const refundAmount = isCodPrepayment && order.prepaymentAmount
      ? order.prepaymentAmount
      : order.total;
    const refundLabel = isCodPrepayment ? "Аванс" : "Оплата";

    try {
      let refundSynced = false;

      // If we have keycrmPaymentId, cancel the specific payment record
      if (order.keycrmPaymentId) {
        try {
          await this.client.request(
            "PUT",
            `/order/${order.keycrmOrderId}/payment/${order.keycrmPaymentId}`,
            { status: "canceled" },
            "order",
            orderId
          );
          refundSynced = true;
          logger.info("Payment refund synced via payment update", {
            orderId,
            keycrmPaymentId: order.keycrmPaymentId,
            isCodPrepayment,
            refundAmount,
          });
        } catch (e) {
          // Оплату вже скасовано в KeyCRM (напр. менеджером) — це і є потрібний стан
          if (e instanceof Error && /canceled payments cannot be updated/i.test(e.message)) {
            refundSynced = true;
          }
          logger.warn("Payment update endpoint failed, falling back to comment", {
            orderId,
            error: e instanceof Error ? e.message : String(e),
          });
        }
      }

      // Comment with order number, amount, and transaction details
      const orderNum = order.publicOrderNumber || order.orderNumber;
      const amountStr = (refundAmount / 100).toFixed(2);
      const txId = order.externalPaymentId || "N/A";

      const commentText = refundSynced
        ? `${refundLabel} WayForPay скасовано / кошти повернено. Замовлення сайту: ${orderNum}. Сума: ${amountStr} грн. Transaction ID: ${txId}. Фінансовий запис у KeyCRM синхронізовано.`
        : `Увага: ${refundLabel.toLowerCase()} WayForPay повернено. Замовлення сайту: ${orderNum}. Сума: ${amountStr} грн. Transaction ID: ${txId}. Потрібна ручна перевірка фінансового запису.`;

      // Не затираємо опис доставки (у т.ч. позначку про іншого отримувача) — дописуємо під ним
      await this.client.request(
        "PUT",
        `/order/${order.keycrmOrderId}`,
        { manager_comment: `${KeyCRMMapper.buildManagerComment(order)}\n\n${commentText}` },
        "order",
        orderId
      );

      await OrderRepository.updateKeycrmSync(orderId, {
        keycrmSyncStatus: "synced",
        keycrmSyncError: null,
      });

      logger.info("Payment refund info synced to KeyCRM", {
        orderId,
        keycrmOrderId: order.keycrmOrderId,
        refundSynced,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await OrderRepository.updateKeycrmSync(orderId, {
        keycrmSyncStatus: "failed",
        keycrmSyncError: `Refund sync: ${message.substring(0, 400)}`,
        keycrmSyncRetries: { increment: 1 },
      });
      logger.error("Payment refund sync failed", { orderId, error: message.substring(0, 300) });
    }
  }

  /**
   * Sync payment reversal — delegates to syncPaymentRefund for full financial sync.
   */
  async syncPaymentReversal(orderId: string): Promise<void> {
    return this.syncPaymentRefund(orderId);
  }

  async retrySync(orderId: string): Promise<{ success: boolean; error?: string }> {
    try {
      const order = await OrderRepository.findById(orderId);
      if (!order) return { success: false, error: "Order not found" };

      // Refund/cancel → sync reversal
      const isRefundable = ["failed", "refunded", "cancelled", "prepayment_failed"].includes(order.paymentStatus);
      if (isRefundable && order.keycrmOrderId) {
        await this.syncPaymentReversal(orderId);
      } else if (order.paymentPurpose === "cod_prepayment" && ["partial_paid", "awaiting_prepayment"].includes(order.paymentStatus)) {
        // COD prepayment → спеціальна функція
        await this.syncCodPrepaymentToKeyCRM(orderId);
      } else if (["paid", "partial_paid"].includes(order.paymentStatus)) {
        // Paid order → централізована синхронізація оплати
        await this.syncPaymentToKeyCRM(orderId);
      } else {
        // Інше (unpaid, pending) → створити замовлення / довести оплату
        await this.createOrder(orderId);
      }

      // Функції синхронізації не кидають помилок, а пишуть статус — результат читаємо з БД
      const after = await OrderRepository.findById(orderId);
      if (after?.keycrmSyncStatus === "synced") return { success: true };
      return { success: false, error: after?.keycrmSyncError || `Статус синхронізації: ${after?.keycrmSyncStatus}` };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /**
   * Автоматичний повтор синхронізації (викликається фоновим таймером кожні кілька хвилин).
   * Кожне замовлення повторюється з наростаючою паузою; коли спроби вичерпано —
   * сповіщення в Telegram (один раз, при переході через ліміт).
   */
  static async processPendingSyncs(): Promise<{
    processed: number;
    succeeded: number;
    failed: number;
  }> {
    if (process.env.CRM_SYNC_ENABLED === "false") {
      return { processed: 0, succeeded: 0, failed: 0 };
    }
    if (!process.env.KEYCRM_API_KEY) {
      logger.warn("KEYCRM_API_KEY not set, skipping sync");
      return { processed: 0, succeeded: 0, failed: 0 };
    }

    const service = new KeyCRMService();
    const now = new Date();
    // Оплачені доводимо довше (до PAYMENT_RETRY_WINDOW_DAYS діб, паузи до доби), решту — як раніше
    const candidates = (await OrderRepository.findPendingSync(MAX_PAYMENT_SYNC_RETRIES, PAYMENT_RETRY_WINDOW_DAYS))
      .filter((o) => isPaidOnSite(o)
        ? !o.keycrmSyncError?.startsWith(MANUAL_ACTION_PREFIX)
        : o.keycrmSyncRetries < MAX_SYNC_RETRIES && now.getTime() - new Date(o.createdAt).getTime() <= 2 * 24 * 60 * 60 * 1000);
    // Пауза рахується від останнього запиту в KeyCRM, а не від updatedAt: фонова звірка оновлює замовлення
    // кожні кілька хвилин, і довгі паузи інакше ніколи б не настали
    const lastAttempts = await OrderRepository.lastKeycrmAttempts(candidates.map((o) => o.id));
    const due = candidates
      .filter((o) => isPaidOnSite(o)
        ? isRetryDue(o.keycrmSyncRetries, lastAttempts.get(o.id) ?? null, now)
        : now.getTime() - new Date(o.updatedAt).getTime() >= retryDelayMs(o.keycrmSyncRetries))
      .slice(0, 10);

    let succeeded = 0;
    let failed = 0;

    for (const order of due) {
      const result = await service.retrySync(order.id);
      if (result.success) {
        succeeded++;
        continue;
      }
      failed++;

      // Захист від нескінченного циклу: спроба без результату теж рахується
      let after = await OrderRepository.findById(order.id);
      if (after && after.keycrmSyncRetries === order.keycrmSyncRetries) {
        await prisma.order.update({ where: { id: order.id }, data: { keycrmSyncRetries: { increment: 1 } } });
        after = await OrderRepository.findById(order.id);
      }
      if (!after || after.keycrmSyncError?.startsWith(MANUAL_ACTION_PREFIX)) continue; // уже сповістили

      const limit = isPaidOnSite(after) ? MAX_PAYMENT_SYNC_RETRIES : MAX_SYNC_RETRIES;
      if (after.keycrmSyncRetries >= limit) {
        const reason = result.error || after.keycrmSyncError || "невідома помилка";
        if (isPaidOnSite(after)) {
          const { notifyPaidOrderCrmProblem } = await import("@/services/PaymentCrmAlert");
          await notifyPaidOrderCrmProblem(after.id, { kind: "retries_exhausted", reason, attempts: after.keycrmSyncRetries });
        } else {
          const orderNum = after.publicOrderNumber || after.orderNumber;
          await notifyCrmSyncFailed({
            orderId: after.id,
            orderNumber: orderNum,
            keycrmOrderId: after.keycrmOrderId,
            reason,
            attempts: after.keycrmSyncRetries,
          });
        }
      }
    }

    if (due.length > 0) {
      logger.info("Pending syncs processed", { processed: due.length, succeeded, failed });
    }

    return { processed: due.length, succeeded, failed };
  }
}

function isPaidOnSite(order: { paymentStatus: string }): boolean {
  return SITE_PAID_STATUSES.includes(order.paymentStatus);
}

function isNotFound(e: unknown): boolean {
  return e instanceof IntegrationError && (e.details as Record<string, unknown> | undefined)?.status === 404;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Пауза перед наступною автоматичною спробою: 1, 2, 5, 10, 20, 40, 60, 120 хв (~4 год сумарно). */
function retryDelayMs(retries: number): number {
  const minutes = [1, 2, 5, 10, 20, 40, 60, 120];
  return minutes[Math.min(retries, minutes.length - 1)] * 60 * 1000;
}
