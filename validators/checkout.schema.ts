import { z } from "zod";
import { phoneSchema } from "./common.schema";
import { gardenPlanSchema } from "./garden.schema";

export const checkoutSchema = z.object({
  customerName: z.string().min(2, "Вкажіть ім'я").max(100),
  customerPhone: phoneSchema,
  customerEmail: z.string().email("Невірний email").max(255).optional().or(z.literal("")),
  deliveryMethod: z.enum(["nova_poshta_branch", "nova_poshta_courier"]),
  deliveryCity: z.string().min(1, "Вкажіть місто").max(200),
  deliveryAddress: z.string().max(500).optional(),
  deliveryBranchRef: z.string().max(200).optional(),
  deliveryBranchName: z.string().max(500).optional(),
  comment: z.string().max(1000).optional(),
  paymentMethod: z.string().min(1, "Оберіть спосіб оплати"),
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        quantity: z.number().int().min(1).max(99),
      })
    )
    .min(1, "Кошик порожній"),
  utmSource: z.string().max(200).optional(),
  utmMedium: z.string().max(200).optional(),
  utmCampaign: z.string().max(200).optional(),
  utmTerm: z.string().max(200).optional(),
  utmContent: z.string().max(200).optional(),
  idempotencyKey: z.string().min(1).max(100),
  agreedToTerms: z.boolean().optional().default(true),
  // Окремий отримувач (якщо посилку забирає не покупець)
  recipientName: z.string().trim().min(2, "Вкажіть ім'я та прізвище отримувача").max(100).optional(),
  recipientPhone: phoneSchema.optional(),
  // Особистий кабінет: зберегти адресу доставки
  saveAddress: z.boolean().optional(),
  deliveryCityRef: z.string().max(100).optional(),
  deliveryCityShort: z.string().max(200).optional(),
  deliveryCityArea: z.string().max(200).optional(),
  // «Захист саду»: план із браузера (переноситься в кабінет) і «весь сезон одним замовленням» (−5%)
  gardenPlan: gardenPlanSchema.optional(),
  gardenSeasonOrder: z.boolean().optional(),
}).refine((d) => !d.recipientName === !d.recipientPhone, {
  message: "Вкажіть ім'я та телефон отримувача",
  path: ["recipientPhone"],
});

export type CheckoutInput = z.infer<typeof checkoutSchema>;
