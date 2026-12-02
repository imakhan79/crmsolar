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
import { LayoutGrid, List, Pencil, Phone, Search, Trash2 } from "lucide-react";
import { deleteLead, updateLeadStage } from "@/lib/actions/leads";
import { branchName, LEAD_STAGES, leadStageLabel } from "@/lib/constants";
import { daysSince, formatPKR, formatPKRCompact } from "@/lib/format";
import type { Lead, LeadStage } from "@/lib/types";
import { useRealtimeRefresh } from "@/hooks/use-realtime-refresh";
import { toastResult } from "@/components/app/toast-result";
import { NativeSelect } from "@/components/app/native-select";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { EditLeadDialog, LostReasonDialog } from "./lead-dialogs";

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
}: {
  initialLeads: Lead[];
  names: Record<string, string>;
  canEdit: boolean;
  canEditDetails: boolean;
  canDelete: boolean;
  showBranch: boolean;
}) {
  // Local optimistic overrides on top of server data (server data refreshes via realtime).
  const [overrides, setOverrides] = useState<Record<string, LeadStage>>({});
  const [view, setView] = useState<"board" | "list">("board");
  const [query, setQuery] = useState("");
  const [, startTransition] = useTransition();
  const [editing, setEditing] = useState<Lead | null>(null);
  const [losing, setLosing] = useState<Lead | null>(null);

  useRealtimeRefresh("leads", () => setOverrides({}));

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
      toastResult({ ok: false, error: "Leads are won by accepting a proposal. Open the proposal and click Accept." });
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
                      onEdit={canEditDetails ? () => setEditing(l) : undefined}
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
                {showBranch && <TableHead>Branch</TableHead>}
                <TableHead>DISCO</TableHead>
                <TableHead>Bill ref (14-digit)</TableHead>
                <TableHead className="text-right">Monthly bill</TableHead>
                <TableHead className="text-right">Est. value</TableHead>
                <TableHead>Stage</TableHead>
                <TableHead>Owner</TableHead>
                {(canDelete || canEditDetails) && <TableHead />}
              </TableRow>
            </TableHeader>
            <TableBody>
              {leads.length === 0 && (
                <TableRow>
                  <TableCell colSpan={9} className="py-8 text-center text-muted-foreground">No leads found.</TableCell>
                </TableRow>
              )}
              {leads.map((l) => (
                <TableRow key={l.id}>
                  <TableCell>
                    <div className="font-medium">{l.customer_name}</div>
                    <div className="text-xs text-muted-foreground">{l.phone} · {l.connection_type}</div>
                  </TableCell>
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
                  {(canDelete || canEditDetails) && (
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        {canEditDetails && (
                          <Button variant="ghost" size="icon-sm" aria-label={`Edit ${l.customer_name}`} onClick={() => setEditing(l)}>
                            <Pencil />
                          </Button>
                        )}
                        {canDelete && l.stage !== "closed_won" && <DeleteButton id={l.id} name={l.customer_name} />}
                      </div>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <EditLeadDialog lead={editing} onClose={() => setEditing(null)} />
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
  onEdit,
}: {
  lead: Lead;
  owner?: string;
  draggable: boolean;
  showBranch: boolean;
  onEdit?: () => void;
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
        <h3 className="font-medium leading-snug">{lead.customer_name}</h3>
        <div className="flex shrink-0 items-center gap-1">
          <Badge variant="outline" className="text-[10px]">{lead.disco}</Badge>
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
      </div>
      {lead.utility_ref && <div className="mt-1 font-mono text-[11px] text-muted-foreground">Ref {lead.utility_ref}</div>}
      {lead.stage === "lost" && lead.lost_reason && (
        <div className="mt-1 line-clamp-2 text-[11px] italic text-muted-foreground">Lost: {lead.lost_reason}</div>
      )}
      <div className="mt-2 flex items-center justify-between text-xs">
        <span className="tabular-nums">Bill {formatPKRCompact(lead.monthly_bill_pkr)}/mo</span>
        <span className="font-medium tabular-nums">{formatPKRCompact(lead.estimated_value_pkr)}</span>
      </div>
      <div className="mt-2 flex items-center justify-between text-[11px] text-muted-foreground">
        <span>{owner ?? "Unassigned"}{showBranch ? ` · ${branchName(lead.branch_id)}` : ""}</span>
        <span className={cn(age > 7 && !["closed_won", "lost"].includes(lead.stage) && "font-medium text-primary")}>
          {age}d in stage
        </span>
      </div>
    </article>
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
