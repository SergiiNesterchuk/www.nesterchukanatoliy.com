import { z } from "zod";
import { phoneSchema } from "./common.schema";

const nameSchema = (message: string) => z.string().trim().min(1, message).max(50);

export const profileSchema = z.object({
  firstName: nameSchema("Вкажіть ім'я"),
  lastName: nameSchema("Вкажіть прізвище"),
  phone: phoneSchema.optional().or(z.literal("")),
});

export const addressSchema = z
  .object({
    label: z.string().trim().max(50).optional().or(z.literal("")),
    recipientFirstName: nameSchema("Вкажіть ім'я отримувача"),
    recipientLastName: nameSchema("Вкажіть прізвище отримувача"),
    recipientPhone: phoneSchema,
    deliveryMethod: z.enum(["nova_poshta_branch", "nova_poshta_courier"]),
    cityRef: z.string().min(1, "Оберіть місто").max(100),
    cityName: z.string().min(1, "Оберіть місто").max(200),
    cityShort: z.string().max(200).optional(),
    cityArea: z.string().max(200).optional(),
    warehouseRef: z.string().max(100).optional(),
    warehouseName: z.string().max(500).optional(),
    courierAddress: z.string().trim().max(500).optional(),
    isDefault: z.boolean().optional(),
  })
  .superRefine((a, ctx) => {
    if (a.deliveryMethod === "nova_poshta_branch" && !a.warehouseRef) {
      ctx.addIssue({ code: "custom", path: ["warehouseRef"], message: "Оберіть відділення" });
    }
    if (a.deliveryMethod === "nova_poshta_courier" && !a.courierAddress) {
      ctx.addIssue({ code: "custom", path: ["courierAddress"], message: "Вкажіть адресу" });
    }
  });

export type AddressInput = z.infer<typeof addressSchema>;

export const stockSubscriptionSchema = z.object({
  productId: z.string().min(1),
  email: z.string().trim().toLowerCase().email("Невірний email").max(255),
});
