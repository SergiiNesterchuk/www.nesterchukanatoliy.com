import { prisma } from "@/shared/db";
import { createLogger } from "@/shared/logger";
import { splitFullName } from "@/shared/account-rules";
import { AddressService } from "@/services/AddressService";
import type { CheckoutInput } from "@/validators/checkout.schema";

const logger = createLogger("AccountService");

export class AccountService {
  /**
   * Після замовлення покупця, що увійшов: заповнити порожній профіль і (за галочкою) зберегти адресу.
   * Ніколи не ламає оформлення замовлення — лише пише в лог.
   */
  static async rememberCheckoutDetails(userId: string, input: CheckoutInput): Promise<void> {
    try {
      const user = await prisma.user.findUnique({ where: { id: userId }, select: { firstName: true, lastName: true, phone: true } });
      if (!user) return;

      const buyer = splitFullName(input.customerName);
      const profileUpdate: Record<string, string> = {};
      if (!user.firstName && !user.lastName) {
        profileUpdate.firstName = buyer.firstName;
        if (buyer.lastName) profileUpdate.lastName = buyer.lastName;
      }
      if (!user.phone) profileUpdate.phone = input.customerPhone;
      if (Object.keys(profileUpdate).length > 0) {
        await prisma.user.update({ where: { id: userId }, data: profileUpdate });
      }

      if (input.saveAddress && input.deliveryCityRef) {
        const recipient = splitFullName(input.recipientName || input.customerName);
        await AddressService.saveFromOrder(userId, {
          recipientFirstName: recipient.firstName,
          recipientLastName: recipient.lastName,
          recipientPhone: input.recipientPhone || input.customerPhone,
          deliveryMethod: input.deliveryMethod,
          cityRef: input.deliveryCityRef,
          cityName: input.deliveryCity,
          cityShort: input.deliveryCityShort,
          cityArea: input.deliveryCityArea,
          warehouseRef: input.deliveryBranchRef,
          warehouseName: input.deliveryBranchName,
          courierAddress: input.deliveryAddress,
        });
      }
    } catch (e) {
      logger.warn("Failed to remember checkout details", { userId, error: e instanceof Error ? e.message : String(e) });
    }
  }
}
