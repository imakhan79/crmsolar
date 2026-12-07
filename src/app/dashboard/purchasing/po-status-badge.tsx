import { PO_STATUSES, labelOf } from "@/lib/constants";
import { TONE } from "@/lib/tones";
import type { PoStatus } from "@/lib/types";
import { Badge } from "@/components/ui/badge";

const STYLE: Record<PoStatus, string> = {
  draft: TONE.neutral,
  ordered: TONE.active,
  partially_received: TONE.warn,
  received: TONE.done,
  cancelled: TONE.muted,
};

export function PoStatusBadge({ status }: { status: PoStatus }) {
  return <Badge className={STYLE[status]}>{labelOf(PO_STATUSES, status)}</Badge>;
}
