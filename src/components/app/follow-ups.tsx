"use client";

import { useActionState, useCallback, useEffect, useState, useTransition } from "react";
import { CalendarClock, Check, Mail, MapPin, MessageCircle, Phone, Trash2, Users } from "lucide-react";
import {
  completeFollowUp,
  createFollowUp,
  deleteFollowUp,
  getLeadActivity,
  type ActivityRow,
} from "@/lib/actions/followups";
import { FOLLOWUP_KINDS } from "@/lib/constants";
import { formatDateTime } from "@/lib/format";
import type { ActionResult, FollowUpKind, Lead } from "@/lib/types";
import { toastResult } from "@/components/app/toast-result";
import { NativeSelect } from "@/components/app/native-select";
import { Field } from "@/components/app/field";
import { WhatsAppButton } from "@/components/app/whatsapp-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

export const KIND_ICON: Record<FollowUpKind, React.ComponentType<{ className?: string }>> = {
  call: Phone,
  whatsapp: MessageCircle,
  visit: MapPin,
  meeting: Users,
  email: Mail,
};
export const kindLabel = (k: FollowUpKind) => FOLLOWUP_KINDS.find((x) => x.value === k)?.label ?? k;

export type Person = { id: string; full_name: string; branch_id: number | null; role: string };

const PKT_OFFSET_MS = 5 * 3_600_000; // Pakistan has no daylight saving

/** A `datetime-local` value in Pakistan time. */
export function pktLocal(ms: number) {
  return new Date(ms + PKT_OFFSET_MS).toISOString().slice(0, 16);
}
function pktAt(daysAhead: number, hour: number) {
  const d = new Date(Date.now() + PKT_OFFSET_MS);
  d.setUTCDate(d.getUTCDate() + daysAhead);
  d.setUTCHours(hour, 0, 0, 0);
  return d.toISOString().slice(0, 16);
}
const QUICK_PICKS = [
  { label: "In 2 hours", value: () => pktLocal(Date.now() + 2 * 3_600_000) },
  { label: "Tomorrow 10 am", value: () => pktAt(1, 10) },
  { label: "In 3 days", value: () => pktAt(3, 10) },
  { label: "Next week", value: () => pktAt(7, 10) },
];

/** Overdue / due today / upcoming, judged in Pakistan time. */
export function dueState(dueAt: string, now: number): "overdue" | "today" | "upcoming" {
  const due = new Date(dueAt).getTime();
  if (due < now) return "overdue";
  const dayKey = (ms: number) => new Date(ms + PKT_OFFSET_MS).toISOString().slice(0, 10);
  return dayKey(due) === dayKey(now) ? "today" : "upcoming";
}

function DuePicker({ id, name, value, onChange }: { id: string; name?: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="space-y-1.5">
      <Input id={id} name={name} type="datetime-local" required value={value} onChange={(e) => onChange(e.target.value)} />
      <div className="flex flex-wrap gap-1">
        {QUICK_PICKS.map((q) => (
          <Button key={q.label} type="button" size="xs" variant="outline" onClick={() => onChange(q.value())}>
            {q.label}
          </Button>
        ))}
      </div>
    </div>
  );
}

export function ScheduleFollowUpForm({
  leadId,
  people,
  defaultAssignee,
  onDone,
}: {
  leadId: string;
  people?: Person[];
  defaultAssignee?: string;
  onDone?: () => void;
}) {
  const [due, setDue] = useState(() => pktAt(1, 10));
  const [kind, setKind] = useState<FollowUpKind>("call");
  const [formKey, setFormKey] = useState(0);
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(async (prev, fd) => {
    const res = await createFollowUp(prev, fd);
    toastResult(res);
    if (res.ok) {
      setFormKey((k) => k + 1);
      setDue(pktAt(1, 10));
      onDone?.();
    }
    return res;
  }, null);

  return (
    <form key={formKey} action={action} className="grid gap-3 sm:grid-cols-2">
      <input type="hidden" name="lead_id" value={leadId} />
      <Field label="Type" htmlFor={`fu-kind-${leadId}`}>
        <NativeSelect id={`fu-kind-${leadId}`} name="kind" value={kind} onChange={(e) => setKind(e.target.value as FollowUpKind)}>
          {FOLLOWUP_KINDS.map((k) => (
            <option key={k.value} value={k.value}>{k.label}</option>
          ))}
        </NativeSelect>
      </Field>
      {people && people.length > 1 ? (
        <Field label="Who follows up" htmlFor={`fu-owner-${leadId}`}>
          <NativeSelect id={`fu-owner-${leadId}`} name="assigned_to" defaultValue={defaultAssignee}>
            {people.map((p) => (
              <option key={p.id} value={p.id}>{p.full_name}</option>
            ))}
          </NativeSelect>
        </Field>
      ) : (
        <div className="hidden sm:block" />
      )}
      <Field label="When (Pakistan time)" htmlFor={`fu-due-${leadId}`} className="sm:col-span-2">
        <DuePicker id={`fu-due-${leadId}`} name="due_at" value={due} onChange={setDue} />
      </Field>
      <Field label="Note" htmlFor={`fu-note-${leadId}`} className="sm:col-span-2">
        <Input id={`fu-note-${leadId}`} name="note" maxLength={1000} placeholder="e.g. Confirm survey date, ask for latest bill" />
      </Field>
      {state && !state.ok && <p className="text-sm text-destructive sm:col-span-2">{state.error}</p>}
      <div className="flex justify-end sm:col-span-2">
        <Button type="submit" disabled={pending}>
          <CalendarClock /> {pending ? "Scheduling…" : "Schedule follow-up"}
        </Button>
      </div>
    </form>
  );
}

/** Complete with an outcome; by default also books the next follow-up so the lead never goes cold. */
export function CompleteFollowUpDialog({
  item,
  onClose,
  onDone,
}: {
  item: { id: string; customer: string; kind: FollowUpKind } | null;
  onClose: () => void;
  onDone?: () => void;
}) {
  const [outcome, setOutcome] = useState("");
  const [scheduleNext, setScheduleNext] = useState(true);
  const [nextKind, setNextKind] = useState<FollowUpKind>("call");
  const [nextDue, setNextDue] = useState(() => pktAt(3, 10));
  const [nextNote, setNextNote] = useState("");
  const [pending, startTransition] = useTransition();

  function reset() {
    setOutcome("");
    setScheduleNext(true);
    setNextKind("call");
    setNextDue(pktAt(3, 10));
    setNextNote("");
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!item || !outcome.trim()) return;
    startTransition(async () => {
      const res = await completeFollowUp(
        item.id,
        outcome,
        scheduleNext ? { kind: nextKind, due_at: nextDue, note: nextNote } : undefined
      );
      toastResult(res);
      if (res.ok) {
        reset();
        onDone?.();
        onClose();
      }
    });
  }

  return (
    <Dialog open={!!item} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Complete {item ? kindLabel(item.kind).toLowerCase() : "follow-up"}</DialogTitle>
          <DialogDescription>{item?.customer}: what happened?</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-3">
          <Field label="Outcome *" htmlFor="fu-outcome">
            <Textarea
              id="fu-outcome"
              rows={3}
              required
              maxLength={1000}
              value={outcome}
              onChange={(e) => setOutcome(e.target.value)}
              placeholder="e.g. Spoke to owner, wants 10 kW hybrid, will send bill copy on WhatsApp"
            />
          </Field>
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" checked={scheduleNext} onChange={(e) => setScheduleNext(e.target.checked)} className="size-4 accent-primary" />
            Schedule the next follow-up
          </label>
          {scheduleNext && (
            <div className="grid gap-3 rounded-lg border bg-muted/40 p-3 sm:grid-cols-2">
              <Field label="Type" htmlFor="fu-next-kind">
                <NativeSelect id="fu-next-kind" value={nextKind} onChange={(e) => setNextKind(e.target.value as FollowUpKind)}>
                  {FOLLOWUP_KINDS.map((k) => (
                    <option key={k.value} value={k.value}>{k.label}</option>
                  ))}
                </NativeSelect>
              </Field>
              <Field label="Note" htmlFor="fu-next-note">
                <Input id="fu-next-note" value={nextNote} maxLength={1000} onChange={(e) => setNextNote(e.target.value)} />
              </Field>
              <Field label="When (Pakistan time)" htmlFor="fu-next-due" className="sm:col-span-2">
                <DuePicker id="fu-next-due" value={nextDue} onChange={setNextDue} />
              </Field>
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={pending || !outcome.trim()}>
              <Check /> {pending ? "Saving…" : "Mark done"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Lead follow-ups: what's next, schedule a new one, and the full activity history. */
export function LeadActivityDialog({
  lead,
  onClose,
  canEdit,
  people,
  currentUserId,
  agentName,
}: {
  lead: Pick<Lead, "id" | "customer_name" | "phone" | "branch_id" | "assigned_to"> | null;
  onClose: () => void;
  canEdit: boolean;
  people?: Person[];
  currentUserId: string;
  agentName?: string;
}) {
  // Results are tagged with the lead they belong to, so switching leads never shows stale rows.
  const [loaded, setLoaded] = useState<{ leadId: string; rows: ActivityRow[] | null; error: string | null } | null>(null);
  const rows = loaded && lead && loaded.leadId === lead.id ? loaded.rows : null;
  const error = loaded && lead && loaded.leadId === lead.id ? loaded.error : null;
  const [completing, setCompleting] = useState<ActivityRow | null>(null);
  const [, startTransition] = useTransition();
  const [now] = useState(() => Date.now());

  const load = useCallback(() => {
    if (!lead) return;
    const leadId = lead.id;
    getLeadActivity(leadId).then((res) =>
      setLoaded(res.ok ? { leadId, rows: res.rows, error: null } : { leadId, rows: null, error: res.error })
    );
  }, [lead]);

  useEffect(() => {
    load();
  }, [load]);

  const branchPeople = people?.filter((p) => p.branch_id === lead?.branch_id || p.role === "super_admin");
  const open = rows?.filter((r) => !r.done_at).sort((a, b) => a.due_at.localeCompare(b.due_at)) ?? [];
  const history = rows?.filter((r) => r.done_at) ?? [];

  return (
    <>
      <Dialog open={!!lead && !completing} onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Follow-ups · {lead?.customer_name}</DialogTitle>
            <DialogDescription className="flex flex-wrap items-center gap-2">
              <a href={`tel:${lead?.phone}`} className="inline-flex items-center gap-1 hover:text-primary">
                <Phone className="size-3.5" /> {lead?.phone}
              </a>
              {lead && (
                <WhatsAppButton phone={lead.phone} context="lead" leadId={canEdit ? lead.id : undefined} vars={{ name: lead.customer_name, agent: agentName }} />
              )}
            </DialogDescription>
          </DialogHeader>

          {error && <p className="text-sm text-destructive">{error}</p>}
          {!rows && !error && <p className="text-sm text-muted-foreground">Loading…</p>}

          {rows && (
            <div className="space-y-5">
              <section className="space-y-2">
                <h3 className="font-heading text-sm font-semibold">Coming up</h3>
                {open.length === 0 ? (
                  <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">
                    Nothing scheduled. Every open lead should have a next step. Schedule one below.
                  </p>
                ) : (
                  <ul className="divide-y rounded-lg border">
                    {open.map((r) => {
                      const Icon = KIND_ICON[r.kind];
                      const state = dueState(r.due_at, now);
                      return (
                        <li key={r.id} className="flex items-center gap-3 p-3 text-sm">
                          <Icon className="size-4 shrink-0 text-muted-foreground" />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-medium">{kindLabel(r.kind)}</span>
                              <DueBadge state={state} dueAt={r.due_at} />
                            </div>
                            <div className="truncate text-xs text-muted-foreground">
                              {r.note ?? "No note"} · {r.assignee ?? "Unassigned"}
                            </div>
                          </div>
                          {canEdit && (
                            <div className="flex shrink-0 gap-1">
                              <Button size="sm" onClick={() => setCompleting(r)}><Check /> Done</Button>
                              <Button
                                size="icon-sm"
                                variant="ghost"
                                aria-label="Remove follow-up"
                                onClick={() =>
                                  startTransition(async () => {
                                    const res = await deleteFollowUp(r.id);
                                    toastResult(res);
                                    if (res.ok) load();
                                  })
                                }
                              >
                                <Trash2 />
                              </Button>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              {canEdit && lead && (
                <section className="space-y-2 rounded-lg border bg-muted/30 p-3">
                  <h3 className="font-heading text-sm font-semibold">Schedule a follow-up</h3>
                  <ScheduleFollowUpForm leadId={lead.id} people={branchPeople} defaultAssignee={lead.assigned_to ?? currentUserId} onDone={load} />
                </section>
              )}

              <section className="space-y-2">
                <h3 className="font-heading text-sm font-semibold">Activity history</h3>
                {history.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No completed activity yet.</p>
                ) : (
                  <ol className="relative space-y-3 border-l-2 border-zinc-200 pl-4">
                    {history.map((r) => {
                      const Icon = KIND_ICON[r.kind];
                      return (
                        <li key={r.id} className="relative text-sm">
                          <span className="absolute -left-[23px] top-0.5 flex size-4 items-center justify-center rounded-full bg-zinc-900 text-white">
                            <Icon className="size-2.5" />
                          </span>
                          <div className="flex flex-wrap items-baseline gap-x-2 text-xs text-muted-foreground">
                            <span className="font-medium text-foreground">{r.note?.startsWith("WhatsApp:") ? r.note : kindLabel(r.kind)}</span>
                            <span>{formatDateTime(r.done_at)}</span>
                            <span>· {r.doneBy ?? r.assignee ?? "—"}</span>
                          </div>
                          {r.outcome && <p className="mt-0.5 whitespace-pre-line text-sm line-clamp-4">{r.outcome}</p>}
                        </li>
                      );
                    })}
                  </ol>
                )}
              </section>
            </div>
          )}
        </DialogContent>
      </Dialog>
      <CompleteFollowUpDialog
        item={completing && lead ? { id: completing.id, customer: lead.customer_name, kind: completing.kind } : null}
        onClose={() => setCompleting(null)}
        onDone={load}
      />
    </>
  );
}

export function DueBadge({ state, dueAt, className }: { state: "overdue" | "today" | "upcoming"; dueAt: string; className?: string }) {
  return (
    <Badge
      className={cn(
        state === "overdue" && "bg-primary text-primary-foreground",
        state === "today" && "bg-zinc-900 text-white",
        state === "upcoming" && "bg-zinc-100 text-zinc-700",
        className
      )}
    >
      {state === "overdue" ? "Overdue · " : state === "today" ? "Today · " : ""}
      {formatDateTime(dueAt)}
    </Badge>
  );
}
