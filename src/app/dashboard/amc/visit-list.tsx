"use client";

import { useActionState, useState, useTransition } from "react";
import Link from "next/link";
import { CalendarPlus, Check, RotateCcw, SkipForward } from "lucide-react";
import { addVisit, assignVisit, completeVisit, reopenVisit, rescheduleVisit, skipVisit } from "@/lib/actions/amc";
import { formatDate } from "@/lib/format";
import { TONE } from "@/lib/tones";
import type { ActionResult, AmcVisitStatus } from "@/lib/types";
import { cn } from "@/lib/utils";
import { toastResult } from "@/components/app/toast-result";
import { NativeSelect } from "@/components/app/native-select";
import { Field } from "@/components/app/field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

export type VisitRow = {
  id: string;
  contract_id: string;
  branch_id: number;
  visit_no: number;
  due_on: string;
  status: AmcVisitStatus;
  assigned_to: string | null;
  done_on: string | null;
  notes: string | null;
  doneBy: string | null;
  /** Shown when listing visits across contracts. */
  contract?: { contract_no: string; customer_name: string; phone: string | null; site_address: string | null; start_date: string; end_date: string };
};

export type StaffOption = { id: string; name: string; branch_id: number | null; role: string };

/** Overdue (red), due within a week (amber), later (neutral). */
function dueTone(due: string, today: string) {
  if (due < today) return TONE.danger;
  const week = new Date(`${today}T00:00:00Z`);
  week.setUTCDate(week.getUTCDate() + 7);
  return due <= week.toISOString().slice(0, 10) ? TONE.warn : TONE.neutral;
}

export function VisitList({
  visits,
  staff,
  canRun,
  canReopen,
  today,
  showContract,
  empty = "No visits.",
}: {
  visits: VisitRow[];
  staff: StaffOption[];
  /** Assign, reschedule, complete and skip (service team). */
  canRun: boolean;
  /** Undo a done or skipped visit (managers). */
  canReopen: boolean;
  /** YYYY-MM-DD in Pakistan time, from the server. */
  today: string;
  showContract?: boolean;
  empty?: string;
}) {
  const [completing, setCompleting] = useState<VisitRow | null>(null);
  const [skipping, setSkipping] = useState<VisitRow | null>(null);

  if (!visits.length) return <p className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">{empty}</p>;
  return (
    <>
      <ul className="divide-y rounded-lg border">
        {visits.map((v) => (
          <VisitItem
            key={`${v.id}-${v.status}-${v.due_on}-${v.assigned_to}`}
            visit={v}
            staff={staff.filter((s) => s.branch_id === v.branch_id && ["engineer", "support_agent", "branch_manager"].includes(s.role))}
            canRun={canRun}
            canReopen={canReopen}
            today={today}
            showContract={showContract}
            onComplete={() => setCompleting(v)}
            onSkip={() => setSkipping(v)}
          />
        ))}
      </ul>
      <CompleteDialog visit={completing} today={today} onClose={() => setCompleting(null)} />
      <SkipDialog visit={skipping} onClose={() => setSkipping(null)} />
    </>
  );
}

function VisitItem({
  visit: v,
  staff,
  canRun,
  canReopen,
  today,
  showContract,
  onComplete,
  onSkip,
}: {
  visit: VisitRow;
  staff: StaffOption[];
  canRun: boolean;
  canReopen: boolean;
  today: string;
  showContract?: boolean;
  onComplete: () => void;
  onSkip: () => void;
}) {
  const [pending, startTransition] = useTransition();
  const run = (fn: () => Promise<ActionResult>) => startTransition(async () => toastResult(await fn()));
  const scheduled = v.status === "scheduled";
  const assignee = staff.find((s) => s.id === v.assigned_to)?.name;

  return (
    <li className="flex flex-wrap items-center gap-3 px-3 py-2.5 text-sm">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          {showContract && v.contract ? (
            <Link href={`/dashboard/amc/${v.contract_id}`} className="font-medium hover:text-primary hover:underline">
              {v.contract.customer_name}
            </Link>
          ) : (
            <span className="font-medium">Visit {v.visit_no}</span>
          )}
          {showContract && v.contract && <span className="font-mono text-xs text-muted-foreground">{v.contract.contract_no} · visit {v.visit_no}</span>}
          {scheduled ? (
            <Badge className={dueTone(v.due_on, today)}>
              {v.due_on < today ? "Overdue · " : ""}
              {formatDate(v.due_on)}
            </Badge>
          ) : v.status === "done" ? (
            <Badge className={TONE.done}>Done {formatDate(v.done_on)}</Badge>
          ) : (
            <Badge className={TONE.muted}>Skipped</Badge>
          )}
        </div>
        <div className="mt-0.5 truncate text-xs text-muted-foreground">
          {showContract && v.contract ? [v.contract.site_address, v.contract.phone].filter(Boolean).join(" · ") : `Due ${formatDate(v.due_on)}`}
          {v.status === "done" && v.doneBy ? ` · by ${v.doneBy}` : ""}
          {v.notes ? ` · ${v.notes}` : ""}
        </div>
      </div>

      {scheduled && canRun ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <NativeSelect
            aria-label="Assigned to"
            className="h-7 w-40 text-xs"
            value={v.assigned_to ?? ""}
            disabled={pending}
            onChange={(e) => run(() => assignVisit(v.id, e.target.value || null))}
          >
            <option value="">Unassigned</option>
            {staff.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </NativeSelect>
          <Input
            aria-label={`Reschedule visit ${v.visit_no}`}
            type="date"
            className="h-7 w-36 text-xs"
            defaultValue={v.due_on}
            min={v.contract?.start_date}
            max={v.contract?.end_date}
            disabled={pending}
            onBlur={(e) => e.target.value && e.target.value !== v.due_on && run(() => rescheduleVisit(v.id, e.target.value))}
          />
          <Button size="sm" variant="ghost" disabled={pending} onClick={onSkip} title="Skip with a reason">
            <SkipForward /> Skip
          </Button>
          <Button size="sm" disabled={pending} onClick={onComplete}>
            <Check /> Done
          </Button>
        </div>
      ) : (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          {scheduled && <span>{assignee ?? "Unassigned"}</span>}
          {!scheduled && canReopen && (
            <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => reopenVisit(v.id))} title="Undo a mistaken entry">
              <RotateCcw /> Reopen
            </Button>
          )}
        </div>
      )}
    </li>
  );
}

function CompleteDialog({ visit, today, onClose }: { visit: VisitRow | null; today: string; onClose: () => void }) {
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(async (prev, fd) => {
    const res = await completeVisit(prev, fd);
    toastResult(res);
    if (res.ok) onClose();
    return res;
  }, null);
  return (
    <Dialog open={!!visit} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Visit {visit?.visit_no} done</DialogTitle>
          <DialogDescription>{visit?.contract?.customer_name ?? "Record what was done on site."}</DialogDescription>
        </DialogHeader>
        {visit && (
          <form action={action} className="grid gap-3" key={visit.id}>
            <input type="hidden" name="id" value={visit.id} />
            <Field label="Date of visit *" htmlFor="visit-done-on">
              <Input id="visit-done-on" name="done_on" type="date" required max={today} defaultValue={today} />
            </Field>
            <Field label="What was done / found" htmlFor="visit-notes">
              <Textarea
                id="visit-notes"
                name="notes"
                rows={3}
                maxLength={2000}
                defaultValue={visit.notes ?? ""}
                placeholder="e.g. Cleaned 24 panels, tightened MC4 on string 2, inverter OK, generation 41 kWh/day"
              />
            </Field>
            {state && !state.ok && <p className="text-sm text-destructive">{state.error}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
              <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Mark done"}</Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function SkipDialog({ visit, onClose }: { visit: VisitRow | null; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const [pending, startTransition] = useTransition();
  return (
    <Dialog open={!!visit} onOpenChange={(o) => !o && (setReason(""), onClose())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Skip visit {visit?.visit_no}?</DialogTitle>
          <DialogDescription>It stays on the contract as skipped. A manager can reopen it.</DialogDescription>
        </DialogHeader>
        <Field label="Reason *" htmlFor="visit-skip-reason">
          <Textarea id="visit-skip-reason" rows={2} maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Customer away, rain, site locked" />
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Back</Button>
          <Button
            disabled={pending || !reason.trim()}
            onClick={() =>
              visit &&
              startTransition(async () => {
                const res = await skipVisit(visit.id, reason);
                toastResult(res);
                if (res.ok) {
                  setReason("");
                  onClose();
                }
              })
            }
          >
            Skip visit
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** An extra visit within the term. */
export function AddVisitForm({ contractId, min, max }: { contractId: string; min: string; max: string }) {
  const [due, setDue] = useState("");
  const [pending, startTransition] = useTransition();
  return (
    <div className={cn("flex flex-wrap items-end gap-2")}>
      <Field label="Extra visit on" htmlFor={`add-visit-${contractId}`}>
        <Input id={`add-visit-${contractId}`} type="date" min={min} max={max} value={due} onChange={(e) => setDue(e.target.value)} className="w-40" />
      </Field>
      <Button
        variant="outline"
        disabled={pending || !due}
        onClick={() =>
          startTransition(async () => {
            const res = await addVisit(contractId, due);
            toastResult(res);
            if (res.ok) setDue("");
          })
        }
      >
        <CalendarPlus /> Add visit
      </Button>
    </div>
  );
}
