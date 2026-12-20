/**
 * Звіт (лише читання): замовлення, оплачені через WayForPay за останні N днів (без повернення у WayForPay),
 * у яких у KeyCRM немає оплати. Нічого не змінює ні на сайті, ні в KeyCRM, ні у WayForPay.
 *
 *   PGOPTIONS="-c default_transaction_read_only=on" DATABASE_URL=<url> KEYCRM_API_KEY=<key> \
 *     npx tsx scripts/report-payment-crm-mismatch.ts [днів=30]
 */
import { findPaidOrders, checkOrder } from "@/services/PaymentCrmReconciler";

const PAYMENT_LABELS: Record<string, string> = {
  paid: "оплачено", partial_paid: "аванс", refunded: "«кошти повернено»", cancelled: "«платіж скасовано»",
  failed: "не пройшла", pending: "очікує",
};

function kyiv(date: Date): string {
  return new Intl.DateTimeFormat("uk-UA", { timeZone: "Europe/Kyiv", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(date);
}

async function main() {
  const days = Number(process.argv[2]) || 30;
  const orders = await findPaidOrders(days, new Date());
  console.error(`Оплачених через WayForPay за ${days} днів (без повернення): ${orders.length}. Перевіряю в KeyCRM…`);

  const problems = [];
  for (const order of orders) {
    const result = await checkOrder(order);
    if (!result.ok) problems.push(result);
    await new Promise((r) => setTimeout(r, 1100)); // ліміт KeyCRM API
  }

  console.log(`Перевірено: ${orders.length}. Оплата є на сайті, але немає в KeyCRM: ${problems.length}\n`);
  for (const p of problems) {
    console.log([
      p.orderNumber,
      `оплачено ${kyiv(p.paidAt)}, ${(p.paidAmount / 100).toFixed(0)} грн`,
      `на сайті: ${PAYMENT_LABELS[p.sitePaymentStatus] || p.sitePaymentStatus} / статус ${p.siteStatus}`,
      p.keycrmOrderId ? `KeyCRM #${p.keycrmOrderId}` : "KeyCRM: немає",
      p.problem,
    ].join(" | "));
  }
  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
