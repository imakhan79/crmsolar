"use client";

import { useEffect, useState, useTransition } from "react";
import { AlertOctagon, BellRing, Clock, Gauge, PackageCheck, Radio, Sparkles, WifiOff, Zap } from "lucide-react";
import { assignTicket, updateTicket } from "@/lib/actions/tickets";
import {
  branchName,
  OPEN_TICKET_STATUSES,
  TICKET_CATEGORIES,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  labelOf,
} from "@/lib/constants";
import { formatDateTime } from "@/lib/format";
import type { AppRole, Ticket, TicketCategory, TicketPriority, TicketStatus } from "@/lib/types";
import { useRealtimeRefresh } from "@/hooks/use-realtime-refresh";
import { BrandBadge } from "@/components/app/brand";
import { toastResult } from "@/components/app/toast-result";
import { NativeSelect } from "@/components/app/native-select";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { TONE } from "@/lib/tones";
import { WhatsAppButton } from "@/components/app/whatsapp-button";

type Tech = { id: string; name: string; role: AppRole; branch_id: number | null };

const CATEGORY_ICON: Record<TicketCategory, React.ComponentType<{ className?: string }>> = {
  grid_over_voltage: Zap,
  inverter_error: AlertOctagon,
  zero_export: Gauge,
  wifi_offline: WifiOff,
  amc_cleaning: Sparkles,
  fusionsolar_alarm: BellRing,
  warranty_rma: PackageCheck,
};

const PRIORITY_STYLE: Record<TicketPriority, string> = {
  critical: TONE.danger,
  high: TONE.active,
  medium: TONE.warn,
  low: TONE.neutral,
};

function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

export function SupportDesk({
  tickets,
  technicians,
  canEdit,
  showBranch,
  showBrand,
  currentUserId,
}: {
  tickets: (Ticket & { serial_no?: string | null })[];
  technicians: Tech[];
  canEdit: boolean;
  showBranch: boolean;
  showBrand: boolean;
  currentUserId: string;
}) {
  const now = useNow();
  const [view, setView] = useState<"open" | "mine" | "breached" | "resolved">("open");
  const [category, setCategory] = useState<TicketCategory | "">("");

  useRealtimeRefresh("tickets", (p) => {
    if (p.eventType === "INSERT") toastResult({ ok: true, message: `New ticket ${String(p.new.ticket_no ?? "")}` });
  });

  const isOpen = (t: Ticket) => OPEN_TICKET_STATUSES.includes(t.status);
  const breached = (t: Ticket) => isOpen(t) && new Date(t.sla_due_at).getTime() < now;
  const views = {
    open: isOpen,
    mine: (t: Ticket) => isOpen(t) && t.assigned_to === currentUserId,
    breached,
    resolved: (t: Ticket) => !isOpen(t),
  };
  const list = tickets.filter(views[view]).filter((t) => !category || t.category === category);

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-5">
        {TICKET_CATEGORIES.map((c) => {
          const Icon = CATEGORY_ICON[c.value];
          const n = tickets.filter((t) => isOpen(t) && t.category === c.value).length;
          const active = category === c.value;
          return (
            <button
              key={c.value}
              type="button"
              onClick={() => setCategory(active ? "" : c.value)}
              aria-pressed={active}
              className={cn(
                "flex items-center gap-3 rounded-xl border bg-card p-3 text-left transition-colors hover:bg-muted/60",
                active && "ring-2 ring-primary"
              )}
            >
              <Icon className="size-5 text-primary" />
              <div>
                <div className="text-lg font-semibold tabular-nums leading-none">{n}</div>
                <div className="text-xs text-muted-foreground">{c.label}</div>
              </div>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            ["open", "Open"],
            ["mine", "Assigned to me"],
            ["breached", "SLA breached"],
            ["resolved", "Resolved (30d)"],
          ] as const
        ).map(([v, l]) => (
          <Button key={v} size="sm" variant={view === v ? "default" : "outline"} onClick={() => setView(v)}>
            {l} ({tickets.filter(views[v]).length})
          </Button>
        ))}
        <span className="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground">
          <Radio className="size-3.5 animate-pulse text-primary" /> Live updates
        </span>
      </div>

      {list.length === 0 && <Card className="p-8 text-center text-sm text-muted-foreground">No tickets in this view.</Card>}
      <div className="grid gap-3 lg:grid-cols-2">
        {list.map((t) => (
          <TicketCard
            key={t.id}
            ticket={t}
            now={now}
            technicians={technicians.filter((x) => x.branch_id === t.branch_id)}
            canEdit={canEdit}
            showBranch={showBranch}
            showBrand={showBrand}
          />
        ))}
      </div>
    </div>
  );
}

function SlaTimer({ ticket, now }: { ticket: Ticket; now: number }) {
  const due = new Date(ticket.sla_due_at).getTime();
  const start = new Date(ticket.created_at).getTime();
  if (!OPEN_TICKET_STATUSES.includes(ticket.status)) {
    const met = ticket.resolved_at && new Date(ticket.resolved_at).getTime() <= due;
    return (
      <Badge className={met ? TONE.done : TONE.danger}>
        {met ? "SLA met" : "SLA missed"}
      </Badge>
    );
  }
  const diff = due - now;
  const abs = Math.abs(diff);
  const h = Math.floor(abs / 3_600_000);
  const m = Math.floor((abs % 3_600_000) / 60_000);
  const s = Math.floor((abs % 60_000) / 1000);
  const text = `${h}h ${String(m).padStart(2, "0")}m ${String(s).padStart(2, "0")}s`;
  const pct = Math.min(100, Math.max(0, ((now - start) / (due - start)) * 100));
  const tone = diff < 0 ? "red" : pct > 75 ? "amber" : "ok";

  return (
    <div className="w-40 space-y-1 text-right">
      <div
        className={cn(
          "flex items-center justify-end gap-1 font-mono text-sm font-semibold tabular-nums",
          tone === "red" && "text-primary",
          tone === "amber" && "text-amber-700",
          tone === "ok" && "text-foreground"
        )}
        aria-label={diff < 0 ? `SLA overdue by ${h} hours ${m} minutes` : `${h} hours ${m} minutes left in SLA`}
      >
        <Clock className="size-3.5" />
        {diff < 0 ? `−${text}` : text}
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
        <div
          className={cn("h-full rounded-full", tone === "red" ? "bg-primary" : tone === "amber" ? "bg-amber-500" : "bg-zinc-900 dark:bg-zinc-100")}
          style={{ width: `${diff < 0 ? 100 : pct}%` }}
        />
      </div>
      <div className="text-[11px] text-muted-foreground">{diff < 0 ? "Overdue" : "Remaining"} · due {formatDateTime(ticket.sla_due_at)}</div>
    </div>
  );
}

function TicketCard({
  ticket: t,
  now,
  technicians,
  canEdit,
  showBranch,
  showBrand,
}: {
  ticket: Ticket & { serial_no?: string | null };
  now: number;
  technicians: Tech[];
  canEdit: boolean;
  showBranch: boolean;
  showBrand: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const Icon = CATEGORY_ICON[t.category];
  const run = (fn: () => ReturnType<typeof updateTicket>) => startTransition(async () => toastResult(await fn()));

  return (
    <Card className={cn("gap-3 p-4", OPEN_TICKET_STATUSES.includes(t.status) && new Date(t.sla_due_at).getTime() < now && "border-red-300")}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs text-muted-foreground">{t.ticket_no}</span>
            <Badge className={PRIORITY_STYLE[t.priority]}>{labelOf(TICKET_PRIORITIES, t.priority)}</Badge>
            {showBrand && <BrandBadge brand={t.brand} />}
            {showBranch && <Badge variant="secondary">{branchName(t.branch_id)}</Badge>}
          </div>
          <div className="mt-1 flex items-center gap-1.5 font-medium">
            <Icon className="size-4 text-primary" /> {labelOf(TICKET_CATEGORIES, t.category)}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span>{t.customer_name}{t.phone ? ` · ${t.phone}` : ""}</span>
            {t.serial_no && <span className="font-mono text-xs text-muted-foreground">SN {t.serial_no}</span>}
            {t.phone && (
              <WhatsAppButton
                compact
                phone={t.phone}
                context="ticket"
                vars={{ name: t.customer_name, brand: t.brand, ticketNo: t.ticket_no, issue: labelOf(TICKET_CATEGORIES, t.category) }}
              />
            )}
          </div>
        </div>
        <SlaTimer ticket={t} now={now} />
      </div>
      {t.description && <p className="text-sm text-muted-foreground">{t.description}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <NativeSelect
          aria-label="Assign technician"
          className="h-7 w-48 text-xs"
          value={t.assigned_to ?? ""}
          disabled={!canEdit || pending}
          onChange={(e) => run(() => assignTicket(t.id, e.target.value || null))}
        >
          <option value="">Unassigned</option>
          {technicians.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name} ({x.role === "engineer" ? "Engineer" : x.role === "support_agent" ? "Support" : "Manager"})
            </option>
          ))}
        </NativeSelect>
        <NativeSelect
          aria-label="Status"
          className="h-7 w-32 text-xs"
          value={t.status}
          disabled={!canEdit || pending}
          onChange={(e) => run(() => updateTicket(t.id, { status: e.target.value as TicketStatus }))}
        >
          {TICKET_STATUSES.map((s) => (
            <option key={s.value} value={s.value}>{s.label}</option>
          ))}
        </NativeSelect>
        <NativeSelect
          aria-label="Priority"
          className="h-7 w-28 text-xs"
          value={t.priority}
          disabled={!canEdit || pending}
          onChange={(e) => run(() => updateTicket(t.id, { priority: e.target.value as TicketPriority }))}
        >
          {TICKET_PRIORITIES.map((p) => (
            <option key={p.value} value={p.value}>{p.label}</option>
          ))}
        </NativeSelect>
        <span className="ml-auto text-[11px] text-muted-foreground">Opened {formatDateTime(t.created_at)}</span>
      </div>
    </Card>
  );
}
