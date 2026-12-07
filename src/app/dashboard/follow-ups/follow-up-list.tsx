"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { AlarmClock, CalendarCheck2, Check, History, Phone } from "lucide-react";
import { rescheduleFollowUp } from "@/lib/actions/followups";
import { branchName, leadStageLabel } from "@/lib/constants";
import { formatDateTime } from "@/lib/format";
import type { Brand, FollowUpKind, Lead, LeadStage } from "@/lib/types";
import { useRealtimeRefresh } from "@/hooks/use-realtime-refresh";
import { toastResult } from "@/components/app/toast-result";
import { WhatsAppButton } from "@/components/app/whatsapp-button";
import {
  CompleteFollowUpDialog,
  dueState,
  KIND_ICON,
  kindLabel,
  LeadActivityDialog,
  type Person,
} from "@/components/app/follow-ups";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type FollowUpItem = {
  id: string;
  kind: FollowUpKind;
  due_at: string;
  note: string | null;
  assignee: string | null;
  lead: { id: string; brand: Brand; customer_name: string; phone: string; stage: LeadStage; branch_id: number; assigned_to: string | null };
};

const PKT_OFFSET_MS = 5 * 3_600_000;
function tomorrowTenPkt() {
  const d = new Date(Date.now() + PKT_OFFSET_MS);
  d.setUTCDate(d.getUTCDate() + 1);
  d.setUTCHours(10, 0, 0, 0);
  return d.toISOString().slice(0, 16);
}

export function FollowUpList({
  items,
  showAssignee,
  showBranch,
  canEdit,
  staff,
  currentUserId,
  agentName,
}: {
  items: FollowUpItem[];
  showAssignee: boolean;
  showBranch: boolean;
  canEdit: boolean;
  staff: Person[];
  currentUserId: string;
  agentName: string;
}) {
  const [now] = useState(() => Date.now());
  const [completing, setCompleting] = useState<FollowUpItem | null>(null);
  const [activityLead, setActivityLead] = useState<FollowUpItem["lead"] | null>(null);
  const [pending, startTransition] = useTransition();

  useRealtimeRefresh("follow_ups");

  const groups = [
    { key: "overdue", title: "Overdue", hint: "Customers waiting on you. Do these first.", rows: items.filter((i) => dueState(i.due_at, now) === "overdue") },
    { key: "today", title: "Today", hint: "Due today, Pakistan time.", rows: items.filter((i) => dueState(i.due_at, now) === "today") },
    { key: "upcoming", title: "Upcoming", hint: "Scheduled for later.", rows: items.filter((i) => dueState(i.due_at, now) === "upcoming") },
  ] as const;

  const snooze = (id: string) =>
    startTransition(async () => {
      const res = await rescheduleFollowUp(id, tomorrowTenPkt());
      toastResult(res.ok ? { ok: true, message: "Moved to tomorrow 10 am" } : res);
    });

  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-3">
        {groups.map((g) => (
          <div
            key={g.key}
            className={cn(
              "rounded-xl border bg-card p-4",
              g.key === "overdue" && g.rows.length > 0 && "border-primary/40 bg-primary/5"
            )}
          >
            <div className="text-sm text-muted-foreground">{g.title}</div>
            <div className={cn("font-heading text-3xl font-bold tabular-nums", g.key === "overdue" && g.rows.length > 0 && "text-primary")}>
              {g.rows.length}
            </div>
          </div>
        ))}
      </div>

      {items.length === 0 && (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed p-10 text-center">
          <CalendarCheck2 className="size-8 text-primary" />
          <p className="font-heading font-semibold">You&apos;re all caught up</p>
          <p className="max-w-sm text-sm text-muted-foreground">
            Schedule follow-ups from any lead on the pipeline. New leads get a first call automatically.
          </p>
        </div>
      )}

      {groups.map(
        (g) =>
          g.rows.length > 0 && (
            <section key={g.key} className="space-y-2">
              <div className="flex items-baseline gap-2">
                <h2 className={cn("font-heading text-base font-bold", g.key === "overdue" && "text-primary")}>
                  {g.title} <span className="font-normal text-muted-foreground">({g.rows.length})</span>
                </h2>
                <span className="text-xs text-muted-foreground">{g.hint}</span>
              </div>
              <ul className="divide-y overflow-hidden rounded-xl border bg-card">
                {g.rows.map((i) => {
                  const Icon = KIND_ICON[i.kind];
                  return (
                    <li
                      key={i.id}
                      className={cn("flex flex-wrap items-center gap-3 p-3 sm:flex-nowrap", g.key === "overdue" && "border-l-4 border-l-primary")}
                    >
                      <div
                        className={cn(
                          "flex size-9 shrink-0 items-center justify-center rounded-lg",
                          g.key === "overdue" ? "bg-primary text-primary-foreground" : "bg-zinc-900 text-primary"
                        )}
                      >
                        <Icon className="size-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link href={`/dashboard/leads/${i.lead.id}`} className="font-medium hover:text-primary hover:underline">{i.lead.customer_name}</Link>
                          <Badge variant="outline" className="text-[10px]">{leadStageLabel(i.lead.stage)}</Badge>
                          {showBranch && <span className="text-xs text-muted-foreground">{branchName(i.lead.branch_id)}</span>}
                        </div>
                        <div className="truncate text-xs text-muted-foreground">
                          <span className={cn("font-medium", g.key === "overdue" ? "text-primary" : "text-foreground")}>
                            {kindLabel(i.kind)} · {formatDateTime(i.due_at)}
                          </span>
                          {i.note ? ` · ${i.note}` : ""}
                          {showAssignee ? ` · ${i.assignee ?? "Unassigned"}` : ""}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <a
                          href={`tel:${i.lead.phone}`}
                          className="inline-flex h-7 items-center gap-1 rounded-md border px-2 text-xs hover:bg-muted"
                          aria-label={`Call ${i.lead.customer_name}`}
                        >
                          <Phone className="size-3.5" /> Call
                        </a>
                        <WhatsAppButton
                          phone={i.lead.phone}
                          context="lead"
                          leadId={canEdit ? i.lead.id : undefined}
                          vars={{ name: i.lead.customer_name, agent: agentName, brand: i.lead.brand }}
                        />
                        <Button size="icon-sm" variant="ghost" aria-label="Lead history" title="History & schedule" onClick={() => setActivityLead(i.lead)}>
                          <History />
                        </Button>
                        {canEdit && (
                          <>
                            <Button size="icon-sm" variant="ghost" aria-label="Move to tomorrow" title="Move to tomorrow 10 am" disabled={pending} onClick={() => snooze(i.id)}>
                              <AlarmClock />
                            </Button>
                            <Button size="sm" onClick={() => setCompleting(i)}>
                              <Check /> Done
                            </Button>
                          </>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          )
      )}

      <CompleteFollowUpDialog
        item={completing ? { id: completing.id, customer: completing.lead.customer_name, kind: completing.kind } : null}
        onClose={() => setCompleting(null)}
      />
      <LeadActivityDialog
        lead={activityLead as Pick<Lead, "id" | "customer_name" | "phone" | "branch_id" | "assigned_to"> | null}
        onClose={() => setActivityLead(null)}
        canEdit={canEdit}
        people={staff}
        currentUserId={currentUserId}
        agentName={agentName}
      />
    </div>
  );
}
