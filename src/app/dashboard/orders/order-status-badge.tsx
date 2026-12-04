import { ORDER_STATUSES, labelOf } from "@/lib/constants";
import { TONE } from "@/lib/tones";
import type { OrderStatus } from "@/lib/types";
import { Badge } from "@/components/ui/badge";

const STYLE: Record<OrderStatus, string> = {
  quotation: TONE.neutral,
  confirmed: TONE.active,
  dispatched: TONE.warn,
  delivered: TONE.done,
  cancelled: TONE.muted,
};

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  return <Badge className={STYLE[status]}>{labelOf(ORDER_STATUSES, status)}</Badge>;
}

/** Unpaid / part-paid / paid for confirmed and later orders. */
export function PaymentBadge({ total, paid }: { total: number; paid: number }) {
  if (total <= 0) return null;
  if (paid >= total) return <Badge className={TONE.done}>Paid</Badge>;
  if (paid > 0) return <Badge className={TONE.warn}>Part-paid</Badge>;
  return <Badge className={TONE.neutral}>Unpaid</Badge>;
}
