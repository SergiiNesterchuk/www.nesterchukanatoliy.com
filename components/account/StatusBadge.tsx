import { cn } from "@/shared/cn";

/** Колір статусу замовлення, оплати чи доставки для покупця. */
export function statusColor(s: string): string {
  if (["paid", "completed", "delivered", "partial_paid"].includes(s)) return "text-green-700 bg-green-50";
  if (["cancelled", "failed", "refunded", "prepayment_failed"].includes(s)) return "text-red-700 bg-red-50";
  if (["delivery", "shipped", "production", "processing", "in_transit", "preparing", "arrived", "approval"].includes(s)) return "text-blue-700 bg-blue-50";
  if (["delivery_issue", "returned"].includes(s)) return "text-orange-700 bg-orange-50";
  return "text-yellow-700 bg-yellow-50";
}

export function StatusBadge({ value, labels, className }: { value: string; labels: Record<string, string>; className?: string }) {
  return (
    <span className={cn("inline-flex px-2 py-0.5 rounded-full text-xs font-medium", statusColor(value), className)}>
      {labels[value] || value}
    </span>
  );
}
