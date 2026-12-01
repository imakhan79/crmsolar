import { Badge } from "@/components/ui/badge";
import type { ProposalStatus } from "@/lib/types";

const STYLES: Record<ProposalStatus, string> = {
  draft: "bg-zinc-100 text-zinc-700",
  sent: "bg-amber-100 text-amber-800",
  accepted: "bg-emerald-100 text-emerald-800",
  rejected: "bg-red-100 text-red-700",
};

export function ProposalStatusBadge({ status }: { status: ProposalStatus }) {
  return <Badge className={STYLES[status]}>{status[0].toUpperCase() + status.slice(1)}</Badge>;
}
