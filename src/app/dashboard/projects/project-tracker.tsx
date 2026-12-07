"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { AlertTriangle, Check, Search } from "lucide-react";
import { assignProjectTeam, setInstallationStage, setNetMeteringStage } from "@/lib/actions/projects";
import { BrandBadge } from "@/components/app/brand";
import { branchName, INSTALLATION_STAGES, NET_METERING_STAGES, NM_BOTTLENECK_DAYS } from "@/lib/constants";
import { daysSince, formatDate, formatNumber, formatPKR } from "@/lib/format";
import type { AppRole, InstallationStage, NetMeteringStage, Project } from "@/lib/types";
import { toastResult } from "@/components/app/toast-result";
import { NativeSelect } from "@/components/app/native-select";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type Staff = { id: string; name: string; role: AppRole; branch_id: number | null };

export function ProjectTracker({
  projects,
  staff,
  canInstall,
  canNetMeter,
  canAssign,
  showBranch,
  showBrand,
}: {
  projects: Project[];
  staff: Staff[];
  canInstall: boolean;
  canNetMeter: boolean;
  canAssign: boolean;
  showBranch: boolean;
  /** Both companies are listed together: tag each with its company. */
  showBrand: boolean;
}) {
  const [query, setQuery] = useState("");
  const [view, setView] = useState<"all" | "installing" | "net_metering" | "stalled" | "complete">("all");
  const [now] = useState(() => Date.now());

  const isStalled = (p: Project) =>
    !!p.net_metering_stage && p.net_metering_stage !== "green_meter_installed" && daysSince(p.nm_stage_entered_at, now) > NM_BOTTLENECK_DAYS;

  const filters = {
    all: () => true,
    installing: (p: Project) => p.installation_stage !== "handover",
    net_metering: (p: Project) => p.installation_stage === "handover" && p.net_metering_stage !== "green_meter_installed",
    stalled: isStalled,
    complete: (p: Project) => p.net_metering_stage === "green_meter_installed",
  } as const;

  const list = projects.filter(filters[view]).filter((p) => {
    const q = query.trim().toLowerCase();
    return !q || p.customer_name.toLowerCase().includes(q) || p.project_no.toLowerCase().includes(q) || p.utility_ref?.includes(q);
  });
  const stalledCount = projects.filter(isStalled).length;

  return (
    <div className="space-y-4">
      {stalledCount > 0 && (
        <div role="alert" className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          <AlertTriangle className="size-4 shrink-0" />
          <span>
            <b>{stalledCount}</b> net metering application{stalledCount > 1 ? "s have" : " has"} been stuck in the same DISCO stage for more than{" "}
            {NM_BOTTLENECK_DAYS} days.
          </span>
          <Button size="xs" variant="outline" className="ml-auto" onClick={() => setView("stalled")}>Show</Button>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full max-w-xs">
          <Search className="absolute left-2.5 top-2 size-4 text-muted-foreground" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search customer, project #, ref" className="pl-8" />
        </div>
        {(
          [
            ["all", "All"],
            ["installing", "Installing"],
            ["net_metering", "In net metering"],
            ["stalled", "Stalled > 14d"],
            ["complete", "Green meter live"],
          ] as const
        ).map(([v, l]) => (
          <Button key={v} size="sm" variant={view === v ? "default" : "outline"} onClick={() => setView(v)}>
            {l} ({projects.filter(filters[v]).length})
          </Button>
        ))}
      </div>

      {list.length === 0 && <Card className="p-8 text-center text-sm text-muted-foreground">No projects in this view.</Card>}
      {list.map((p) => (
        <ProjectCard
          key={p.id}
          project={p}
          staff={staff.filter((s) => s.branch_id === p.branch_id)}
          stalled={isStalled(p)}
          now={now}
          canInstall={canInstall}
          canNetMeter={canNetMeter}
          canAssign={canAssign}
          showBranch={showBranch}
          showBrand={showBrand}
        />
      ))}
    </div>
  );
}

function ProjectCard({
  project: p,
  staff,
  stalled,
  now,
  canInstall,
  canNetMeter,
  canAssign,
  showBranch,
  showBrand,
}: {
  project: Project;
  staff: Staff[];
  stalled: boolean;
  now: number;
  canInstall: boolean;
  canNetMeter: boolean;
  canAssign: boolean;
  showBranch: boolean;
  /** Both companies are listed together: tag each with its company. */
  showBrand: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const instIdx = INSTALLATION_STAGES.findIndex((s) => s.value === p.installation_stage);
  const nmIdx = p.net_metering_stage ? NET_METERING_STAGES.findIndex((s) => s.value === p.net_metering_stage) : -1;
  const nmDays = daysSince(p.nm_stage_entered_at, now);
  const engineer = staff.find((s) => s.id === p.engineer_id)?.name;
  const coordinator = staff.find((s) => s.id === p.coordinator_id)?.name;

  const run = (fn: () => Promise<Parameters<typeof toastResult>[0]>) => startTransition(async () => toastResult(await fn()));

  return (
    <Card className={cn("gap-4 p-4", stalled && "border-red-300")}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Link href={`/dashboard/projects/${p.id}`} className="font-medium hover:text-primary hover:underline">
              {p.customer_name}
            </Link>
            <Link href={`/dashboard/projects/${p.id}`} className="font-mono text-xs text-muted-foreground hover:text-primary hover:underline">
              {p.project_no}
            </Link>
            <Badge variant="outline">{p.disco}</Badge>
            {showBrand && <BrandBadge brand={p.brand} />}
            {showBranch && <Badge variant="secondary">{branchName(p.branch_id)}</Badge>}
            {stalled && (
              <Badge variant="destructive">
                <AlertTriangle className="size-3" /> Bottleneck · {nmDays} days
              </Badge>
            )}
          </div>
          <div className="mt-0.5 text-xs text-muted-foreground">
            {formatNumber(p.system_kw, 2)} kWp · started {formatDate(p.start_date)}
            {p.commissioned_at ? ` · commissioned ${formatDate(p.commissioned_at)}` : ""}
            {p.utility_ref ? ` · ref ${p.utility_ref}` : ""}
          </div>
          <PaymentLine id={p.id} contract={Number(p.contract_value_pkr)} paid={Number(p.paid_pkr)} />
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          {canAssign ? (
            <>
              <NativeSelect
                aria-label="Engineer"
                className="h-7 w-40 text-xs"
                value={p.engineer_id ?? ""}
                disabled={pending}
                onChange={(e) => run(() => assignProjectTeam(p.id, { engineer_id: e.target.value || null }))}
              >
                <option value="">Engineer: none</option>
                {staff.filter((s) => ["engineer", "branch_manager"].includes(s.role)).map((s) => (
                  <option key={s.id} value={s.id}>Eng: {s.name}</option>
                ))}
              </NativeSelect>
              <NativeSelect
                aria-label="Net metering coordinator"
                className="h-7 w-44 text-xs"
                value={p.coordinator_id ?? ""}
                disabled={pending}
                onChange={(e) => run(() => assignProjectTeam(p.id, { coordinator_id: e.target.value || null }))}
              >
                <option value="">Coordinator: none</option>
                {staff.filter((s) => ["net_metering_coord", "branch_manager"].includes(s.role)).map((s) => (
                  <option key={s.id} value={s.id}>NM: {s.name}</option>
                ))}
              </NativeSelect>
            </>
          ) : (
            <span className="text-muted-foreground">Eng: {engineer ?? "—"} · NM: {coordinator ?? "—"}</span>
          )}
        </div>
      </div>

      <Stepper
        title="Installation"
        steps={INSTALLATION_STAGES}
        currentIndex={instIdx}
        done={p.installation_stage === "handover"}
        editable={canInstall && !pending}
        onSelect={(v) => run(() => setInstallationStage(p.id, v as InstallationStage))}
        meta={`${daysSince(p.install_stage_entered_at, now)}d in stage`}
      />
      <Stepper
        title="DISCO net metering"
        steps={NET_METERING_STAGES}
        currentIndex={nmIdx}
        done={p.net_metering_stage === "green_meter_installed"}
        editable={canNetMeter && !pending}
        alert={stalled}
        onSelect={(v) => run(() => setNetMeteringStage(p.id, v as NetMeteringStage))}
        meta={p.net_metering_stage ? `${nmDays}d in stage` : "Not started"}
      />
    </Card>
  );
}

/** Received vs contract at a glance; the project page has the receipts. */
function PaymentLine({ id, contract, paid }: { id: string; contract: number; paid: number }) {
  const balance = contract - paid;
  return (
    <Link href={`/dashboard/projects/${id}`} className="mt-0.5 inline-block text-xs text-muted-foreground hover:text-primary hover:underline">
      {contract <= 0
        ? "No contract value set"
        : balance <= 0
          ? `Paid in full · ${formatPKR(contract)}`
          : `Received ${formatPKR(paid)} of ${formatPKR(contract)} · balance ${formatPKR(balance)}`}
    </Link>
  );
}

function Stepper({
  title,
  steps,
  currentIndex,
  done,
  editable,
  alert,
  onSelect,
  meta,
}: {
  title: string;
  steps: { value: string; label: string }[];
  currentIndex: number;
  done: boolean;
  editable: boolean;
  alert?: boolean;
  onSelect: (v: string) => void;
  meta: string;
}) {
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between text-xs">
        <span className="font-medium">{title}</span>
        <span className={cn("text-muted-foreground", alert && "font-medium text-red-700")}>{meta}</span>
      </div>
      <ol className="grid gap-1" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>
        {steps.map((s, i) => {
          const complete = i < currentIndex || (done && i === currentIndex);
          const current = i === currentIndex && !done;
          return (
            <li key={s.value}>
              <button
                type="button"
                disabled={!editable || i === currentIndex}
                onClick={() => onSelect(s.value)}
                title={editable ? `Set to ${s.label}` : s.label}
                aria-current={current ? "step" : undefined}
                className={cn(
                  "flex w-full flex-col items-start gap-1 rounded-md border-t-4 px-1.5 pt-1.5 text-left text-[11px] leading-tight transition-colors",
                  complete && "border-t-zinc-900 text-foreground dark:border-t-zinc-100",
                  current && (alert ? "border-t-primary bg-primary/10 font-semibold text-primary" : "border-t-primary font-semibold text-foreground"),
                  !complete && !current && "border-t-muted text-muted-foreground",
                  editable && i !== currentIndex && "hover:bg-muted"
                )}
              >
                <span className="flex items-center gap-1">
                  {complete && <Check className="size-3 text-primary" />}
                  {s.label}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
