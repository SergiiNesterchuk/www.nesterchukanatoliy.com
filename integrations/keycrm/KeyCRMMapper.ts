import type { KeyCRMOrderCreate } from "./types";
import { toHryvni } from "@/shared/money";
import { normalizePhoneUA } from "@/shared/phone";

interface LocalOrder {
  id: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  customerEmail: string | null;
  deliveryMethod: string;
  deliveryCity: string | null;
  deliveryAddress: string | null;
  deliveryBranchRef: string | null;
  deliveryBranchName: string | null;
  comment: string | null;
  recipientName?: string | null;
  recipientPhone?: string | null;
  total: number;
  paymentStatus: string;
  paymentPurpose: string | null;
  prepaymentAmount: number | null;
  paymentMethod: string;
  externalPaymentId: string | null;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  utmTerm: string | null;
  utmContent: string | null;
  items: Array<{
    name: string;
    sku: string;
    price: number;
    quantity: number;
    imageUrl: string | null;
  }>;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function stripUndefined<T extends Record<string, any>>(obj: T): T {
  const result = {} as T;
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      (result as Record<string, unknown>)[key] = value;
    }
  }
  return result;
}

/** Окремий отримувач — першим рядком, щоб менеджер не пропустив при створенні ТТН. */
export function otherRecipientLine(order: Pick<LocalOrder, "recipientName" | "recipientPhone">): string | null {
  if (!order.recipientName && !order.recipientPhone) return null;
  const recipientPhone = order.recipientPhone ? normalizePhoneUA(order.recipientPhone) : "";
  return `⚠️ ВІДПРАВИТИ ІНШІЙ ЛЮДИНІ (не покупцю): ${[order.recipientName, recipientPhone].filter(Boolean).join(", ")}`;
}

function buildDeliveryComment(order: LocalOrder): string {
  const parts: string[] = [];
  const recipient = otherRecipientLine(order);
  if (recipient) parts.push(recipient);
  parts.push(`Замовлення з сайту: ${order.orderNumber}`);

  // Delivery info
  const deliveryType = order.deliveryMethod === "nova_poshta_courier" ? "Адресна" : "Відділення/Поштомат";
  parts.push(`Доставка: Нова Пошта (${deliveryType})`);

  if (order.deliveryCity) parts.push(`Місто: ${order.deliveryCity}`);

  if (order.deliveryBranchName) {
    parts.push(`Відділення: ${order.deliveryBranchName}`);
  }
  if (order.deliveryAddress && order.deliveryMethod === "nova_poshta_courier") {
    parts.push(`Адреса: ${order.deliveryAddress}`);
  }
  if (order.deliveryBranchRef) {
    parts.push(`NP Ref: ${order.deliveryBranchRef}`);
  }

  // Prepayment info
  if (order.prepaymentAmount && order.prepaymentAmount > 0) {
    const prepUAH = order.prepaymentAmount / 100;
    const remainUAH = (order.total - order.prepaymentAmount) / 100;
    parts.push(`Аванс: ${prepUAH} грн (WayForPay)`);
    if (remainUAH > 0) parts.push(`Решта при отриманні: ${remainUAH} грн`);
  }

  if (order.comment?.trim()) {
    parts.push(`Коментар клієнта: ${order.comment.trim()}`);
  }

  return parts.join("\n");
}

export class KeyCRMMapper {
  /** Коментар менеджера: доставка, окремий отримувач, аванс, коментар клієнта. Базовий текст для всіх оновлень коментаря. */
  static buildManagerComment(order: LocalOrder): string {
    return buildDeliveryComment(order);
  }

  static mapOrderToKeycrm(
    order: LocalOrder,
    sourceId: number
  ): KeyCRMOrderCreate {
    const deliveryService = this.mapDeliveryService(order.deliveryMethod);
    const phone = normalizePhoneUA(order.customerPhone);
    const buyerName = (order.customerName || "").trim() || "Клієнт";

    const buyer: KeyCRMOrderCreate["buyer"] = {
      full_name: buyerName,
      phone,
    };
    if (order.customerEmail && order.customerEmail.trim() && order.customerEmail.includes("@")) {
      buyer.email = order.customerEmail.trim();
    }

    const products = order.items.map((item) => {
      const product: KeyCRMOrderCreate["products"][0] = {
        name: (item.name || "").trim() || "Товар",
        sku: item.sku || undefined,
        price: Number(toHryvni(item.price)) || 0,
        quantity: Number(item.quantity) || 1,
      };
      if (item.imageUrl) product.picture = item.imageUrl;
      return stripUndefined(product);
    });

    // Build structured shipping for KeyCRM right panel
    // KeyCRM fields: shipping_address_city, shipping_receive_point, shipping_secondary_line,
    // recipient_full_name, recipient_phone, warehouse_ref
    // Отримувач посилки: окремий (якщо покупець вказав) або сам покупець
    const shipping: KeyCRMOrderCreate["shipping"] = {
      shipping_address_city: order.deliveryCity || "",
      recipient_full_name: (order.recipientName || "").trim() || buyerName,
      recipient_phone: order.recipientPhone ? normalizePhoneUA(order.recipientPhone) : phone,
    };

    // Receive point = warehouse/postomat description (shown in KeyCRM delivery panel)
    if (order.deliveryBranchName) {
      shipping.shipping_receive_point = order.deliveryBranchName;
    }

    // Secondary line = courier address or additional delivery info
    if (order.deliveryAddress && order.deliveryMethod === "nova_poshta_courier") {
      shipping.shipping_secondary_line = order.deliveryAddress;
    }

    // Nova Poshta warehouse Ref — requires delivery_service_id in KeyCRM
    // Changed default shipping_type_id from 4 to 5 (correct Nova Poshta account)
    const npServiceId = process.env.KEYCRM_NOVA_POSHTA_SERVICE_ID || "5";
    if (order.deliveryBranchRef) {
      shipping.warehouse_ref = order.deliveryBranchRef;
      shipping.delivery_service_id = parseInt(npServiceId, 10);
    }

    const keycrmOrder: KeyCRMOrderCreate = {
      source_id: sourceId,
      buyer,
      products,
      shipping,
    };

    if (order.comment?.trim()) {
      keycrmOrder.buyer_comment = order.comment.trim();
    }

    // UTM
    if (order.utmSource) keycrmOrder.utm_source = order.utmSource;
    if (order.utmMedium) keycrmOrder.utm_medium = order.utmMedium;
    if (order.utmCampaign) keycrmOrder.utm_campaign = order.utmCampaign;
    if (order.utmTerm) keycrmOrder.utm_term = order.utmTerm;
    if (order.utmContent) keycrmOrder.utm_content = order.utmContent;

    // Manager comment with full delivery details for TTN creation
    keycrmOrder.manager_comment = buildDeliveryComment(order);

    // Payment records for KeyCRM
    // КРИТИЧНО: передавати ТІЛЬКИ payment_method_id (число), без payment_method string
    const orderNum = order.orderNumber;
    const isCodPrepayment = order.paymentPurpose === "cod_prepayment";
    const fullPaymentMethodId = this.getPaymentMethodId(order.paymentMethod, order.paymentPurpose);
    const prepaymentMethodId = this.getPaymentMethodId(order.paymentMethod, "cod_prepayment");
    const codMethodId = parseInt(process.env.KEYCRM_PAYMENT_METHOD_COD_ID || "17", 10);

    if (order.paymentStatus === "paid" && !isCodPrepayment) {
      // 100% онлайн-оплата — ID 8
      keycrmOrder.payments = [
        {
          payment_method_id: fullPaymentMethodId,
          amount: Number(toHryvni(order.total)) || 0,
          status: "paid",
          description: order.externalPaymentId
            ? `WayForPay: ${order.externalPaymentId}. Замовлення сайту: ${orderNum}`
            : `Оплата карткою. Замовлення сайту: ${orderNum}`,
        },
      ];
    } else if (this.isWayForPayMethod(order.paymentMethod) && !isCodPrepayment) {
      // 100% WayForPay інвойс, ще не оплачено — ID 8
      keycrmOrder.payments = [
        {
          payment_method_id: fullPaymentMethodId,
          amount: Number(toHryvni(order.total)) || 0,
          status: "not_paid",
          description: `WayForPay інвойс створено. Замовлення сайту: ${orderNum}. Очікує оплати.`,
        },
      ];
    } else if (order.paymentStatus === "partial_paid" && order.prepaymentAmount) {
      // COD: передплата оплачена — ID 12 для передплати, ID 16 для решти
      const prepaymentUAH = Number(toHryvni(order.prepaymentAmount)) || 0;
      const remainingUAH = Number(toHryvni(order.total - order.prepaymentAmount)) || 0;

      keycrmOrder.payments = [
        {
          payment_method_id: prepaymentMethodId,
          amount: prepaymentUAH,
          status: "paid",
          description: `WayForPay аванс ${prepaymentUAH} грн${order.externalPaymentId ? `. WayForPay: ${order.externalPaymentId}` : ""}. Замовлення сайту: ${orderNum}`,
        },
      ];

      if (remainingUAH > 0) {
        keycrmOrder.payments.push({
          payment_method_id: codMethodId,
          amount: remainingUAH,
          status: "not_paid",
          description: `Решта ${remainingUAH} грн при отриманні. Замовлення сайту: ${orderNum}`,
        });
      }
    } else if (isCodPrepayment && ["awaiting_prepayment", "pending"].includes(order.paymentStatus)) {
      // COD: передплата ще не оплачена — ID 12 для not_paid + ID 16 для решти
      const prepaymentUAH = Number(toHryvni(order.prepaymentAmount || 0)) || 0;
      const remainingUAH = Number(toHryvni(order.total - (order.prepaymentAmount || 0))) || 0;

      keycrmOrder.payments = [
        {
          payment_method_id: prepaymentMethodId,
          amount: prepaymentUAH,
          status: "not_paid",
          description: `WayForPay аванс. Замовлення сайту: ${orderNum}. Очікує оплати.`,
        },
      ];

      if (remainingUAH > 0) {
        keycrmOrder.payments.push({
          payment_method_id: codMethodId,
          amount: remainingUAH,
          status: "not_paid",
          description: `Решта ${remainingUAH} грн при отриманні. Замовлення сайту: ${orderNum}`,
        });
      }
    } else if (order.paymentMethod.includes("cod")) {
      // COD без передплати — ID 17
      keycrmOrder.payments = [
        {
          payment_method_id: codMethodId,
          amount: Number(toHryvni(order.total)) || 0,
          status: "not_paid",
          description: `Накладений платіж. Замовлення сайту: ${orderNum}`,
        },
      ];
    } else if (order.paymentMethod === "bank_transfer") {
      // Оплата на рахунок — ID 3
      const bankTransferId = this.getPaymentMethodId("bank_transfer");
      keycrmOrder.payments = [
        {
          payment_method_id: bankTransferId,
          amount: Number(toHryvni(order.total)) || 0,
          status: "not_paid",
          description: `Оплата на рахунок. Реквізити надішле менеджер. Замовлення сайту: ${orderNum}`,
        },
      ];
    }

    return keycrmOrder;
  }

  static mapDeliveryService(method: string): string {
    const mapping: Record<string, string> = {
      nova_poshta_branch: "nova_poshta",
      nova_poshta_courier: "nova_poshta",
    };
    return mapping[method] || "other";
  }

  static mapPaymentMethod(method: string): string {
    const mapping: Record<string, string> = {
      card_online: "card",
    };
    return mapping[method] || "other";
  }

  // KeyCRM payment method IDs:
  // ID 3 = "Оплата на рахунок" — bank transfer
  // ID 8 = "100% Онлайн-оплата банківською карткою (WayForPay)" — повна оплата
  // ID 12 = "Післяплата (Передплата 200грн)" — COD передплата WayForPay
  // ID 17 = "Накладений платіж з Нової Пошти" — COD решта
  static getPaymentMethodId(method: string, purpose?: string | null): number {
    if (purpose === "bank_transfer" || method === "bank_transfer") {
      return parseInt(process.env.KEYCRM_PAYMENT_METHOD_BANK_TRANSFER_ID || "3", 10);
    }
    if (purpose === "cod_prepayment") {
      return parseInt(process.env.KEYCRM_PAYMENT_METHOD_PREPAYMENT_ID || "12", 10);
    }
    if (this.isWayForPayMethod(method)) {
      return parseInt(process.env.KEYCRM_PAYMENT_METHOD_CARD_ID || "8", 10);
    }
    // Fallback для COD — ID 17 (Накладений платіж з Нової Пошти)
    return parseInt(process.env.KEYCRM_PAYMENT_METHOD_COD_ID || "17", 10);
  }

  /** Перевірка чи метод оплати = WayForPay (будь-який варіант назви) */
  static isWayForPayMethod(method: string): boolean {
    return ["card_online", "card_wayforpay", "wayforpay"].includes(method);
  }
}
