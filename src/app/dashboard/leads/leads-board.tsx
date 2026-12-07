"use client";

import { useMemo, useState, useTransition } from "react";
import {
  DndContext,
  PointerSensor,
  KeyboardSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { CSS } from "@dnd-kit/utilities";
import Link from "next/link";
import { Building2, CalendarClock, CalendarPlus, LayoutGrid, List, Pencil, Phone, Search, Trash2 } from "lucide-react";
import { deleteLead, updateLeadStage } from "@/lib/actions/leads";
import { branchName, LEAD_STAGES, leadStageLabel } from "@/lib/constants";
import { daysSince, formatDateTime, formatPKR, formatPKRCompact } from "@/lib/format";
import type { FollowUpKind, Lead, LeadStage } from "@/lib/types";
import { BrandBadge } from "@/components/app/brand";
import { WhatsAppButton } from "@/components/app/whatsapp-button";
import { DueBadge, dueState, KIND_ICON, kindLabel, LeadActivityDialog, type Person } from "@/components/app/follow-ups";
import { useRealtimeRefresh } from "@/hooks/use-realtime-refresh";
import { toastResult } from "@/components/app/toast-result";
import { NativeSelect } from "@/components/app/native-select";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { ConvertLeadDialog, EditLeadDialog, LostReasonDialog } from "./lead-dialogs";

const STAGE_ACCENT: Record<LeadStage, string> = {
  // Grey -> black -> brand red as a lead heats up
  new_inquiry: "border-t-zinc-300",
  site_survey_scheduled: "border-t-zinc-400",
  survey_completed: "border-t-zinc-600",
  proposal_sent: "border-t-zinc-900",
  negotiation: "border-t-red-400",
  closed_won: "border-t-primary",
  lost: "border-t-zinc-300",
};

export function LeadsBoard({
  initialLeads,
  names,
  canEdit,
  canEditDetails,
  canDelete,
  showBranch,
  showBrand,
  nextFollowUp,
  canFollowUp,
  staff,
  currentUserId,
  agentName,
  accountByLead,
  canConvert,
}: {
  initialLeads: Lead[];
  names: Record<string, string>;
  canEdit: boolean;
  canEditDetails: boolean;
  canDelete: boolean;
  showBranch: boolean;
  /** Both companies are listed together: tag each lead with its company. */
  showBrand: boolean;
  nextFollowUp: Record<string, { kind: FollowUpKind; due_at: string }>;
  canFollowUp: boolean;
  staff: Person[];
  currentUserId: string;
  agentName: string;
  /** Lead id -> trade account it was converted to. */
  accountByLead: Record<string, string>;
  canConvert: boolean;
}) {
  // Local optimistic overrides on top of server data (server data refreshes via realtime).
  const [overrides, setOverrides] = useState<Record<string, LeadStage>>({});
  const [view, setView] = useState<"board" | "list">("board");
  const [query, setQuery] = useState("");
  const [, startTransition] = useTransition();
  const [editing, setEditing] = useState<Lead | null>(null);
  const [losing, setLosing] = useState<Lead | null>(null);
  const [activity, setActivity] = useState<Lead | null>(null);
  const [converting, setConverting] = useState<Lead | null>(null);
  const [now] = useState(() => Date.now());

  useRealtimeRefresh("leads", () => setOverrides({}));
  useRealtimeRefresh("follow_ups");

  const leads = useMemo(() => {
    const q = query.trim().toLowerCase();
    return initialLeads
      .map((l) => (overrides[l.id] ? { ...l, stage: overrides[l.id] } : l))
      .filter(
        (l) =>
          !q ||
          l.customer_name.toLowerCase().includes(q) ||
          l.phone.replace(/\s/g, "").includes(q.replace(/\s/g, "")) ||
          l.utility_ref?.includes(q) ||
          l.disco.toLowerCase().includes(q)
      );
  }, [initialLeads, overrides, query]);

  function move(id: string, stage: LeadStage) {
    const current = leads.find((l) => l.id === id);
    if (!current || current.stage === stage) return;
    if (stage === "closed_won") {
      toastResult({ ok: false, error: "Leads are won by accepting a proposal, or by converting them to a dealer account." });
      return;
    }
    if (stage === "lost") {
      setLosing(current);
      return;
    }
    setOverrides((o) => ({ ...o, [id]: stage }));
    startTransition(async () => {
      const res = await updateLeadStage(id, stage);
      if (!res.ok) {
        setOverrides((o) => {
          const rest = { ...o };
          delete rest[id];
          return rest;
        });
      }
      toastResult(res.ok ? { ok: true, message: `Moved to ${leadStageLabel(stage)}` } : res);
    });
  }

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor));

  function onDragEnd(e: DragEndEvent) {
    if (!canEdit || !e.over) return;
    move(String(e.active.id), e.over.id as LeadStage);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full max-w-xs">
          <Search className="absolute left-2.5 top-2 size-4 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name, phone, 14-digit ref, DISCO"
            className="pl-8"
          />
        </div>
        <div className="ml-auto inline-flex rounded-lg border p-0.5">
          <Button size="sm" variant={view === "board" ? "default" : "ghost"} onClick={() => setView("board")}>
            <LayoutGrid /> Board
          </Button>
          <Button size="sm" variant={view === "list" ? "default" : "ghost"} onClick={() => setView("list")}>
            <List /> List
          </Button>
        </div>
      </div>

      {view === "board" ? (
        <DndContext sensors={sensors} onDragEnd={onDragEnd}>
          <div className="flex gap-3 overflow-x-auto pb-4">
            {LEAD_STAGES.map((s) => {
              const items = leads.filter((l) => l.stage === s.value);
              const value = items.reduce((sum, l) => sum + Number(l.estimated_value_pkr), 0);
              return (
                <Column key={s.value} id={s.value} title={s.label} count={items.length} value={value}>
                  {items.map((l) => (
                    <LeadCard
                      key={l.id}
                      lead={l}
                      owner={l.assigned_to ? names[l.assigned_to] : undefined}
                      draggable={canEdit}
                      showBranch={showBranch}
                      showBrand={showBrand}
                      onEdit={canEditDetails ? () => setEditing(l) : undefined}
                      next={nextFollowUp[l.id]}
                      now={now}
                      onFollowUps={() => setActivity(l)}
                      agentName={agentName}
                      logWhatsApp={canFollowUp}
                      accountId={accountByLead[l.id]}
                      onConvert={canConvert && canBeConverted(l, accountByLead) ? () => setConverting(l) : undefined}
                    />
                  ))}
                </Column>
              );
            })}
          </div>
        </DndContext>
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Customer</TableHead>
                {showBrand && <TableHead>Company</TableHead>}
                {showBranch && <TableHead>Branch</TableHead>}
                <TableHead>DISCO</TableHead>
                <TableHead>Bill ref (14-digit)</TableHead>
                <TableHead className="text-right">Monthly bill</TableHead>
                <TableHead className="text-right">Est. value</TableHead>
                <TableHead>Stage</TableHead>
                <TableHead>Owner</TableHead>
                <TableHead>Next follow-up</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {leads.length === 0 && (
                <TableRow>
                  <TableCell colSpan={11} className="py-8 text-center text-muted-foreground">No leads found.</TableCell>
                </TableRow>
              )}
              {leads.map((l) => (
                <TableRow key={l.id}>
                  <TableCell>
                    <Link href={`/dashboard/leads/${l.id}`} className="font-medium hover:text-primary hover:underline">{l.customer_name}</Link>
                    <div className="text-xs text-muted-foreground">{l.phone} · {l.connection_type}</div>
                  </TableCell>
                  {showBrand && <TableCell><BrandBadge brand={l.brand} /></TableCell>}
                  {showBranch && <TableCell>{branchName(l.branch_id)}</TableCell>}
                  <TableCell><Badge variant="outline">{l.disco}</Badge></TableCell>
                  <TableCell className="font-mono text-xs">{l.utility_ref ?? "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatPKR(l.monthly_bill_pkr)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatPKR(l.estimated_value_pkr)}</TableCell>
                  <TableCell>
                    {canEdit ? (
                      <NativeSelect
                        aria-label={`Stage for ${l.customer_name}`}
                        value={l.stage}
                        onChange={(e) => move(l.id, e.target.value as LeadStage)}
                        className="h-7 w-44 text-xs"
                      >
                        {LEAD_STAGES.map((s) => (
                          <option key={s.value} value={s.value} disabled={s.value === "closed_won" && l.stage !== "closed_won"}>
                            {s.label}
                          </option>
                        ))}
                      </NativeSelect>
                    ) : (
                      leadStageLabel(l.stage)
                    )}
                  </TableCell>
                  <TableCell className="text-sm">{l.assigned_to ? names[l.assigned_to] ?? "—" : "—"}</TableCell>
                  <TableCell>
                    {nextFollowUp[l.id] ? (
                      <DueBadge state={dueState(nextFollowUp[l.id].due_at, now)} dueAt={nextFollowUp[l.id].due_at} />
                    ) : (
                      !["closed_won", "lost"].includes(l.stage) && <span className="text-xs font-medium text-primary">None scheduled</span>
                    )}
                  </TableCell>
                  <TableCell>
                      <div className="flex justify-end gap-1">
                        <WhatsAppButton
                          compact
                          phone={l.phone}
                          context="lead"
                          leadId={canFollowUp ? l.id : undefined}
                          vars={{ name: l.customer_name, agent: agentName, brand: l.brand }}
                        />
                        <Button variant="ghost" size="icon-sm" aria-label={`Follow-ups for ${l.customer_name}`} onClick={() => setActivity(l)}>
                          <CalendarClock />
                        </Button>
                        {accountByLead[l.id] ? (
                          <AccountLink accountId={accountByLead[l.id]} name={l.customer_name} />
                        ) : (
                          canConvert && canBeConverted(l, accountByLead) && (
                            <Button variant="ghost" size="icon-sm" aria-label={`Convert ${l.customer_name} to a dealer account`} title="Convert to dealer account" onClick={() => setConverting(l)}>
                              <Building2 />
                            </Button>
                          )
                        )}
                        {canEditDetails && (
                          <Button variant="ghost" size="icon-sm" aria-label={`Edit ${l.customer_name}`} onClick={() => setEditing(l)}>
                            <Pencil />
                          </Button>
                        )}
                        {canDelete && l.stage !== "closed_won" && <DeleteButton id={l.id} name={l.customer_name} />}
                      </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <EditLeadDialog lead={editing} onClose={() => setEditing(null)} />
      <ConvertLeadDialog lead={converting} onClose={() => setConverting(null)} />
      <LeadActivityDialog
        lead={activity}
        onClose={() => setActivity(null)}
        canEdit={canFollowUp}
        people={staff}
        currentUserId={currentUserId}
        agentName={agentName}
      />
      <LostReasonDialog
        lead={losing}
        onClose={() => setLosing(null)}
        onDone={() => {
          if (losing) setOverrides((o) => ({ ...o, [losing.id]: "lost" }));
          setLosing(null);
        }}
      />
    </div>
  );
}

function Column({
  id,
  title,
  count,
  value,
  children,
}: {
  id: LeadStage;
  title: string;
  count: number;
  value: number;
  children: React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return (
    <section
      ref={setNodeRef}
      aria-label={title}
      className={cn(
        "flex w-72 shrink-0 flex-col rounded-xl border border-t-4 bg-muted/40 transition-colors",
        STAGE_ACCENT[id],
        isOver && "bg-primary/5 ring-2 ring-primary/40"
      )}
    >
      <header className="flex items-baseline justify-between px-3 pb-2 pt-3">
        <h2 className="text-sm font-semibold">
          {title} <span className="font-normal text-muted-foreground">({count})</span>
        </h2>
        <span className="text-xs tabular-nums text-muted-foreground">{formatPKRCompact(value)}</span>
      </header>
      <div className="flex min-h-24 flex-col gap-2 px-2 pb-3">{children}</div>
    </section>
  );
}

function LeadCard({
  lead,
  owner,
  draggable,
  showBranch,
  showBrand,
  onEdit,
  next,
  now,
  onFollowUps,
  agentName,
  logWhatsApp,
  accountId,
  onConvert,
}: {
  lead: Lead;
  owner?: string;
  draggable: boolean;
  showBranch: boolean;
  showBrand: boolean;
  onEdit?: () => void;
  next?: { kind: FollowUpKind; due_at: string };
  now: number;
  onFollowUps: () => void;
  agentName: string;
  logWhatsApp: boolean;
  accountId?: string;
  onConvert?: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: lead.id, disabled: !draggable });
  const age = daysSince(lead.stage_changed_at);
  return (
    <article
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform) }}
      {...attributes}
      {...listeners}
      className={cn(
        "rounded-lg border bg-card p-3 text-sm shadow-xs",
        draggable && "cursor-grab active:cursor-grabbing",
        isDragging && "z-50 opacity-80 shadow-lg"
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <h3 className="font-medium leading-snug">
          <Link
            href={`/dashboard/leads/${lead.id}`}
            className="hover:text-primary hover:underline"
            onPointerDown={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
          >
            {lead.customer_name}
          </Link>
        </h3>
        <div className="flex shrink-0 items-center gap-1">
          <Badge variant="outline" className="text-[10px]">{lead.disco}</Badge>
          <WhatsAppButton
            compact
            phone={lead.phone}
            context="lead"
            leadId={logWhatsApp ? lead.id : undefined}
            vars={{ name: lead.customer_name, agent: agentName, brand: lead.brand }}
          />
          {accountId ? (
            <AccountLink accountId={accountId} name={lead.customer_name} compact />
          ) : (
            onConvert && (
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={`Convert ${lead.customer_name} to a dealer account`}
                title="Convert to dealer account"
                onPointerDown={(e) => e.stopPropagation()}
                onKeyDown={(e) => e.stopPropagation()}
                onClick={onConvert}
              >
                <Building2 />
              </Button>
            )
          )}
          {onEdit && (
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={`Edit ${lead.customer_name}`}
              onPointerDown={(e) => e.stopPropagation()}
              onKeyDown={(e) => e.stopPropagation()}
              onClick={onEdit}
            >
              <Pencil />
            </Button>
          )}
        </div>
      </div>
      <div className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
        <Phone className="size-3" /> {lead.phone}
        {showBrand && <BrandBadge brand={lead.brand} className="ml-auto" />}
      </div>
      {lead.utility_ref && <div className="mt-1 font-mono text-[11px] text-muted-foreground">Ref {lead.utility_ref}</div>}
      {lead.stage === "lost" && lead.lost_reason && (
        <div className="mt-1 line-clamp-2 text-[11px] italic text-muted-foreground">Lost: {lead.lost_reason}</div>
      )}
      <div className="mt-2 flex items-center justify-between text-xs">
        <span className="tabular-nums">Bill {formatPKRCompact(lead.monthly_bill_pkr)}/mo</span>
        <span className="font-medium tabular-nums">{formatPKRCompact(lead.estimated_value_pkr)}</span>
      </div>
      <FollowUpStrip lead={lead} next={next} now={now} onClick={onFollowUps} />
      <div className="mt-2 flex items-center justify-between text-[11px] text-muted-foreground">
        <span>{owner ?? "Unassigned"}{showBranch ? ` · ${branchName(lead.branch_id)}` : ""}</span>
        <span className={cn(age > 7 && !["closed_won", "lost"].includes(lead.stage) && "font-medium text-primary")}>
          {age}d in stage
        </span>
      </div>
    </article>
  );
}

/** Next step on the card: red when overdue, a nudge when an open lead has nothing scheduled. */
function FollowUpStrip({
  lead,
  next,
  now,
  onClick,
}: {
  lead: Lead;
  next?: { kind: FollowUpKind; due_at: string };
  now: number;
  onClick: () => void;
}) {
  const closed = lead.stage === "closed_won" || lead.stage === "lost";
  if (!next && closed) return null;
  const state = next ? dueState(next.due_at, now) : null;
  const Icon = next ? KIND_ICON[next.kind] : CalendarPlus;
  return (
    <button
      type="button"
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
      onClick={onClick}
      className={cn(
        "mt-2 flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left text-[11px] transition-colors",
        !next && "border border-dashed border-primary/50 text-primary hover:bg-primary/5",
        state === "overdue" && "bg-primary font-semibold text-primary-foreground hover:bg-primary/90",
        state === "today" && "bg-zinc-900 font-medium text-white hover:bg-zinc-800",
        state === "upcoming" && "bg-muted text-foreground hover:bg-muted/70"
      )}
    >
      <Icon className="size-3 shrink-0" />
      {next ? (
        <span className="truncate">
          {state === "overdue" ? "Overdue: " : state === "today" ? "Today: " : "Next: "}
          {kindLabel(next.kind)} · {formatDateTime(next.due_at)}
        </span>
      ) : (
        <span>No follow-up scheduled. Add one</span>
      )}
    </button>
  );
}

function DeleteButton({ id, name }: { id: string; name: string }) {
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();
  if (!confirming)
    return (
      <Button variant="ghost" size="icon-sm" aria-label={`Delete ${name}`} onClick={() => setConfirming(true)}>
        <Trash2 />
      </Button>
    );
  return (
    <div className="flex gap-1">
      <Button
        variant="destructive"
        size="xs"
        disabled={pending}
        onClick={() => startTransition(async () => toastResult(await deleteLead(id)))}
      >
        Delete
      </Button>
      <Button variant="ghost" size="xs" onClick={() => setConfirming(false)}>Cancel</Button>
    </div>
  );
}

/** Open leads that aren't won by proposal yet can become a trade account. */
function canBeConverted(lead: Lead, accountByLead: Record<string, string>) {
  return !accountByLead[lead.id] && lead.stage !== "lost" && lead.stage !== "closed_won";
}

/** Converted lead: jump to its account's orders. */
function AccountLink({ accountId, name, compact }: { accountId: string; name: string; compact?: boolean }) {
  return (
    <Link
      href={`/dashboard/orders?account=${accountId}`}
      aria-label={`Orders for ${name}'s account`}
      title="Converted to a dealer account: view orders"
      onPointerDown={(e) => e.stopPropagation()}
      className={cn(
        "inline-flex items-center justify-center rounded-md text-green-700 hover:bg-muted",
        compact ? "size-6 [&_svg]:size-3.5" : "size-7 [&_svg]:size-4"
      )}
    >
      <Building2 />
    </Link>
  );
}
