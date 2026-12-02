import { Badge } from "@/components/ui/badge";
import type { ProposalStatus } from "@/lib/types";
import { TONE } from "@/lib/tones";

const STYLES: Record<ProposalStatus, string> = {
  draft: TONE.neutral,
  sent: TONE.active,
  accepted: TONE.done,
  rejected: TONE.muted,
};

export function ProposalStatusBadge({ status }: { status: ProposalStatus }) {
  return <Badge className={STYLES[status]}>{status[0].toUpperCase() + status.slice(1)}</Badge>;
}
