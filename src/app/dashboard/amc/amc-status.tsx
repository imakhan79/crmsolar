import { TONE } from "@/lib/tones";
import { AMC_RENEWAL_DAYS } from "@/lib/constants";
import type { AmcStatus } from "@/lib/types";
import { Badge } from "@/components/ui/badge";

export type AmcPhase = "cancelled" | "upcoming" | "active" | "expiring" | "expired";

/** Where a contract stands today (expiry is derived from its end date). */
export function amcPhase(c: { status: AmcStatus; start_date: string; end_date: string }, today: string): AmcPhase {
  if (c.status === "cancelled") return "cancelled";
  if (c.end_date < today) return "expired";
  if (c.start_date > today) return "upcoming";
  const soon = new Date(`${today}T00:00:00Z`);
  soon.setUTCDate(soon.getUTCDate() + AMC_RENEWAL_DAYS);
  return c.end_date <= soon.toISOString().slice(0, 10) ? "expiring" : "active";
}

const STYLE: Record<AmcPhase, [string, string]> = {
  active: [TONE.done, "Active"],
  upcoming: [TONE.neutral, "Starts later"],
  expiring: [TONE.warn, "Renewal due"],
  expired: [TONE.danger, "Expired"],
  cancelled: [TONE.muted, "Cancelled"],
};

export function AmcPhaseBadge({ phase, renewed }: { phase: AmcPhase; renewed?: boolean }) {
  if (renewed && (phase === "expiring" || phase === "expired")) return <Badge className={TONE.neutral}>Renewed</Badge>;
  const [cls, label] = STYLE[phase];
  return <Badge className={cls}>{label}</Badge>;
}
