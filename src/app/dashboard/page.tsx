import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { AlertTriangle, Banknote, Boxes, CalendarCheck, CalendarClock, Clock, Gauge, HandCoins, Headset, ReceiptText, RefreshCw, Truck, Wallet, Zap } from "lucide-react";
import { requireProfile, resolveBranchFilter } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import {
  AMC_RENEWAL_DAYS,
  BRANCHES,
  brandFromCode,
  brandName,
  branchName,
  LEAD_STAGES,
  NET_METERING_STAGES,
  NM_BOTTLENECK_DAYS,
  OPEN_TICKET_STATUSES,
  TICKET_CATEGORIES,
  labelOf,
  orderBalance,
} from "@/lib/constants";
import { daysSince, formatNumber, formatPKRCompact, nowMs } from "@/lib/format";
import type { LeadStage, NetMeteringStage, TicketCategory } from "@/lib/types";
import { PageHeader } from "@/components/app/page-header";
import { Bone } from "@/components/app/skeletons";
import { BranchFilter } from "@/components/app/branch-filter";
import { BrandFilter } from "@/components/app/brand-filter";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { CapacityChart, FunnelChart } from "./dashboard-charts";

export const metadata: Metadata = { title: "Dashboard" };

const OPEN_STAGES: LeadStage[] = ["new_inquiry", "site_survey_scheduled", "survey_completed", "proposal_sent", "negotiation"];

// The title and a skeleton are part of the prefetched shell, so they show the moment a link is
// clicked; the live, per-user (RLS-filtered) figures stream in behind Suspense.
export default function DashboardPage(props: PageProps<"/dashboard">) {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <DashboardContent {...props} />
    </Suspense>
  );
}

function DashboardSkeleton() {
  return (
    <>
      <PageHeader title="Executive & Regional Dashboard" description="Loading…" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-busy="true" aria-label="Loading dashboard">
        {Array.from({ length: 4 }, (_, i) => (
          <Card key={i}>
            <CardContent className="space-y-2">
              <Bone className="h-4 w-24" />
              <Bone className="h-7 w-32" />
              <Bone className="h-3 w-40" />
            </CardContent>
          </Card>
        ))}
      </div>
      <div className="grid gap-4 xl:grid-cols-5">
        <Card className="xl:col-span-3"><CardContent><Bone className="h-72 w-full" /></CardContent></Card>
        <Card className="xl:col-span-2"><CardContent><Bone className="h-72 w-full" /></CardContent></Card>
      </div>
    </>
  );
}

async function DashboardContent({ searchParams }: PageProps<"/dashboard">) {
  const profile = await requireProfile();
  const sp = await searchParams;
  const branchId = resolveBranchFilter(profile, sp.branch);
  const brand = brandFromCode(sp.brand);
  const supabase = await createClient();

  let leadsQ = supabase.from("leads").select("id, stage, estimated_value_pkr, branch_id");
  let projectsQ = supabase
    .from("projects")
    .select("id, project_no, customer_name, branch_id, system_kw, installation_stage, net_metering_stage, nm_stage_entered_at, commissioned_at, contract_value_pkr, paid_pkr");
  let ticketsQ = supabase
    .from("tickets")
    .select("id, ticket_no, customer_name, category, priority, status, sla_due_at, branch_id")
    .in("status", OPEN_TICKET_STATUSES);
  if (branchId) {
    leadsQ = leadsQ.eq("branch_id", branchId);
    projectsQ = projectsQ.eq("branch_id", branchId);
    ticketsQ = ticketsQ.eq("branch_id", branchId);
  }
  if (brand) {
    leadsQ = leadsQ.eq("brand", brand);
    projectsQ = projectsQ.eq("brand", brand);
    ticketsQ = ticketsQ.eq("brand", brand);
  }
  // AE Solar trading: orders (not when only AE Power is shown) and branch stock.
  const showTrading = brand !== "ae_power";
  let ordersQ = supabase.from("sales_orders").select("status, total_pkr, paid_pkr, returned_pkr, dispatched_at").neq("status", "cancelled");
  let stockQ = supabase.from("stock_levels").select("branch_id, equipment_id, on_hand");
  if (branchId) {
    ordersQ = ordersQ.eq("branch_id", branchId);
    stockQ = stockQ.eq("branch_id", branchId);
  }
  if (brand) ordersQ = ordersQ.eq("brand", brand);
  // Maintenance: active contracts (renewals) and their scheduled visits that are overdue.
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Karachi" });
  let amcQ = supabase.from("amc_contracts").select("id, end_date, start_date, status, renewed_from");
  let overdueQ = supabase
    .from("amc_visits")
    .select("id, contract:amc_contracts!inner(status)", { count: "exact", head: true })
    .eq("status", "scheduled")
    .eq("contract.status", "active")
    .lt("due_on", today);
  if (branchId) {
    amcQ = amcQ.eq("branch_id", branchId);
    overdueQ = overdueQ.eq("branch_id", branchId);
  }
  if (brand) {
    amcQ = amcQ.eq("brand", brand);
    overdueQ = overdueQ.eq("brand", brand);
  }
  const [leadsRes, projectsRes, ticketsRes, ordersRes, stockRes, catalogRes, amcRes, overdueRes] = await Promise.all([
    leadsQ,
    projectsQ,
    ticketsQ,
    showTrading ? ordersQ : Promise.resolve({ data: [] }),
    showTrading ? stockQ : Promise.resolve({ data: [] }),
    showTrading ? supabase.from("equipment_catalog").select("id, unit_price_pkr, reorder_level") : Promise.resolve({ data: [] }),
    amcQ,
    overdueQ,
  ]);

  const leads = leadsRes.data ?? [];
  const projects = projectsRes.data ?? [];
  const tickets = ticketsRes.data ?? [];
  const now = nowMs();

  // KPIs
  const pipelinePkr = leads.filter((l) => OPEN_STAGES.includes(l.stage)).reduce((s, l) => s + Number(l.estimated_value_pkr), 0);
  const openLeads = leads.filter((l) => OPEN_STAGES.includes(l.stage)).length;
  const commissioned = projects.filter((p) => p.installation_stage === "handover");
  const installedKw = commissioned.reduce((s, p) => s + Number(p.system_kw), 0);
  const greenMeters = projects.filter((p) => p.net_metering_stage === "green_meter_installed").length;
  const nmInProcess = projects.filter((p) => p.net_metering_stage && p.net_metering_stage !== "green_meter_installed");
  const bottlenecks = nmInProcess
    .filter((p) => daysSince(p.nm_stage_entered_at, now) > NM_BOTTLENECK_DAYS)
    .sort((a, b) => daysSince(b.nm_stage_entered_at, now) - daysSince(a.nm_stage_entered_at, now));
  const breached = tickets.filter((t) => new Date(t.sla_due_at).getTime() < now);

  // Trading KPIs
  const orders = (ordersRes.data ?? []) as { status: string; total_pkr: number; paid_pkr: number; returned_pkr: number; dispatched_at: string | null }[];
  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);
  const openOrders = orders.filter((o) => o.status === "confirmed" || o.status === "dispatched");
  const quotes = orders.filter((o) => o.status === "quotation");
  const salesThisMonth = orders
    .filter((o) => o.dispatched_at && new Date(o.dispatched_at) >= monthStart)
    .reduce((s, o) => s + Number(o.total_pkr) - Number(o.returned_pkr), 0);
  const receivables = orders
    .filter((o) => o.status !== "quotation")
    .reduce((s, o) => s + Math.max(orderBalance(o), 0), 0);
  const catalogInfo = new Map(
    ((catalogRes.data ?? []) as { id: string; unit_price_pkr: number; reorder_level: number }[]).map((c) => [c.id, c])
  );
  const stockRows = (stockRes.data ?? []) as { branch_id: number; equipment_id: string; on_hand: number }[];
  const stockValue = stockRows.reduce((s, r) => s + Number(r.on_hand) * Number(catalogInfo.get(r.equipment_id)?.unit_price_pkr ?? 0), 0);
  const lowStock = stockRows.filter((r) => {
    const level = catalogInfo.get(r.equipment_id)?.reorder_level ?? 0;
    return level > 0 && Number(r.on_hand) <= level;
  }).length;

  // Service & collections
  const projectBalance = projects.reduce((s, p) => s + Math.max(Number(p.contract_value_pkr) - Number(p.paid_pkr), 0), 0);
  const owing = projects.filter((p) => Number(p.contract_value_pkr) - Number(p.paid_pkr) > 0).length;
  const amcs = (amcRes.data ?? []) as { id: string; end_date: string; start_date: string; status: string; renewed_from: string | null }[];
  const renewed = new Set(amcs.map((a) => a.renewed_from).filter(Boolean));
  const renewBy = new Date(`${today}T00:00:00Z`);
  renewBy.setUTCDate(renewBy.getUTCDate() + AMC_RENEWAL_DAYS);
  const activeAmc = amcs.filter((a) => a.status === "active" && a.end_date >= today);
  const renewalsDue = activeAmc.filter((a) => !renewed.has(a.id) && a.end_date <= renewBy.toISOString().slice(0, 10)).length;
  const overdueVisits = overdueRes.count ?? 0;

  // Monthly commissioned capacity, last 12 months, stacked by branch
  const months: { key: string; label: string }[] = [];
  const d = new Date();
  d.setDate(1);
  for (let i = 11; i >= 0; i--) {
    const m = new Date(d.getFullYear(), d.getMonth() - i, 1);
    months.push({
      key: `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, "0")}`,
      label: m.toLocaleDateString("en-GB", { month: "short", year: "2-digit" }),
    });
  }
  const capacity = months.map(({ key, label }) => {
    const row: Record<string, string | number> = { month: label };
    for (const b of BRANCHES) row[b.code] = 0;
    for (const p of commissioned) {
      if (p.commissioned_at?.slice(0, 7) === key) {
        const code = BRANCHES.find((b) => b.id === p.branch_id)?.code;
        if (code) row[code] = Math.round(((row[code] as number) + Number(p.system_kw)) * 10) / 10;
      }
    }
    return row;
  });
  const capacityBranches = branchId ? BRANCHES.filter((b) => b.id === branchId) : BRANCHES;

  // Funnel: leads that reached at least each stage (lost leads count only as inquiries)
  const order = LEAD_STAGES.filter((s) => s.value !== "lost").map((s) => s.value);
  const reached = (stage: LeadStage) => {
    const idx = order.indexOf(stage);
    return leads.filter((l) => (l.stage === "lost" ? idx === 0 : order.indexOf(l.stage) >= idx)).length;
  };
  const funnel = order.map((stage) => ({ stage: LEAD_STAGES.find((s) => s.value === stage)!.label, count: reached(stage) }));
  const lost = leads.filter((l) => l.stage === "lost").length;
  const won = leads.filter((l) => l.stage === "closed_won").length;
  const decided = won + lost;

  const branchCode = typeof sp.branch === "string" ? sp.branch : null;

  return (
    <>
      <PageHeader
        title="Executive & Regional Dashboard"
        description={
          profile.role === "super_admin"
            ? `${brandName(brand)} · ${branchId ? branchName(branchId) : "all branches"} · pipeline, capacity, net metering and service health`
            : `${brandName(brand)} · ${branchName(profile.branch_id)} branch overview`
        }
      >
        <BrandFilter />
        {profile.role === "super_admin" && <BranchFilter value={branchCode} />}
      </PageHeader>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi icon={Banknote} label="Pipeline value" value={formatPKRCompact(pipelinePkr)} hint={`${openLeads} open opportunities`} />
        <Kpi icon={Zap} label="Installed capacity" value={`${formatNumber(installedKw, 1)} kW`} hint={`${commissioned.length} systems commissioned`} />
        <Kpi
          icon={Gauge}
          label="Active net metering"
          value={formatNumber(greenMeters)}
          hint={`${nmInProcess.length} in DISCO process · ${bottlenecks.length} stalled`}
          alert={bottlenecks.length > 0}
        />
        <Kpi
          icon={Headset}
          label="Open SLA tickets"
          value={formatNumber(tickets.length)}
          hint={`${breached.length} past SLA`}
          alert={breached.length > 0}
        />
      </div>

      {(amcs.length > 0 || projectBalance > 0) && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Service & collections</h2>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Kpi icon={HandCoins} label="Installation balances" value={formatPKRCompact(projectBalance)} hint={`${owing} project(s) not fully paid`} alert={owing > 0} />
            <Kpi icon={CalendarCheck} label="Active AMCs" value={formatNumber(activeAmc.length)} hint="Maintenance contracts in force" href="/dashboard/amc?view=contracts" />
            <Kpi icon={CalendarClock} label="AMC visits overdue" value={formatNumber(overdueVisits)} hint="Scheduled visits past their date" alert={overdueVisits > 0} href="/dashboard/amc" />
            <Kpi icon={RefreshCw} label="AMC renewals due" value={formatNumber(renewalsDue)} hint={`Ending within ${AMC_RENEWAL_DAYS} days, not renewed`} alert={renewalsDue > 0} href="/dashboard/amc?view=renewals" />
          </div>
        </section>
      )}

      {showTrading && (orders.length > 0 || stockRows.length > 0) && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">AE Solar trading</h2>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Kpi icon={ReceiptText} label="Sales this month" value={formatPKRCompact(salesThisMonth)} hint="Dispatched orders" />
            <Kpi
              icon={Truck}
              label="Open orders"
              value={formatNumber(openOrders.length)}
              hint={`${formatPKRCompact(openOrders.reduce((s, o) => s + Number(o.total_pkr), 0))} · ${quotes.length} quotations pending`}
            />
            <Kpi icon={Wallet} label="Receivables" value={formatPKRCompact(receivables)} hint="Confirmed and later, not yet paid" alert={receivables > 0} />
            <Kpi icon={Boxes} label="Stock value" value={formatPKRCompact(stockValue)} hint={`${lowStock} item(s) at or below alert level`} alert={lowStock > 0} />
          </div>
        </section>
      )}

      <div className="grid gap-4 xl:grid-cols-5">
        <Card className="xl:col-span-3">
          <CardHeader>
            <CardTitle>Monthly commissioned capacity (kW)</CardTitle>
            <CardDescription>Systems handed over in the last 12 months{branchId ? "" : ", by branch"}</CardDescription>
          </CardHeader>
          <CardContent>
            <CapacityChart data={capacity} branches={capacityBranches.map((b) => ({ code: b.code, city: b.city }))} />
          </CardContent>
        </Card>
        <Card className="xl:col-span-2">
          <CardHeader>
            <CardTitle>Lead conversion funnel</CardTitle>
            <CardDescription>
              Leads reaching each stage · win rate {decided ? Math.round((won / decided) * 100) : 0}% of decided ({won} won, {lost} lost)
            </CardDescription>
          </CardHeader>
          <CardContent>
            <FunnelChart data={funnel} />
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <AlertTriangle className="size-4 text-primary" /> Net metering bottlenecks
            </CardTitle>
            <CardDescription>Projects stuck in a DISCO stage for more than {NM_BOTTLENECK_DAYS} days</CardDescription>
          </CardHeader>
          <CardContent>
            {bottlenecks.length === 0 ? (
              <p className="text-sm text-muted-foreground">No stalled applications.</p>
            ) : (
              <ul className="divide-y">
                {bottlenecks.slice(0, 6).map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                    <div className="min-w-0">
                      <div className="truncate font-medium">{p.customer_name}</div>
                      <div className="text-xs text-muted-foreground">
                        {p.project_no} · {branchName(p.branch_id)} · {labelOf(NET_METERING_STAGES, p.net_metering_stage as NetMeteringStage)}
                      </div>
                    </div>
                    <Badge variant="destructive">{daysSince(p.nm_stage_entered_at, now)} days</Badge>
                  </li>
                ))}
              </ul>
            )}
            <Link href="/dashboard/projects" className="mt-3 inline-block text-sm text-primary hover:underline">
              Open tracker →
            </Link>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Clock className="size-4 text-primary" /> SLA breaches
            </CardTitle>
            <CardDescription>Open tickets past their resolution deadline</CardDescription>
          </CardHeader>
          <CardContent>
            {breached.length === 0 ? (
              <p className="text-sm text-muted-foreground">All open tickets are within SLA.</p>
            ) : (
              <ul className="divide-y">
                {breached.slice(0, 6).map((t) => (
                  <li key={t.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                    <div className="min-w-0">
                      <div className="truncate font-medium">{t.customer_name}</div>
                      <div className="text-xs text-muted-foreground">
                        {t.ticket_no} · {branchName(t.branch_id)} · {labelOf(TICKET_CATEGORIES, t.category as TicketCategory)}
                      </div>
                    </div>
                    <Badge variant="destructive">
                      {Math.floor((now - new Date(t.sla_due_at).getTime()) / 3_600_000)}h overdue
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
            <Link href="/dashboard/support" className="mt-3 inline-block text-sm text-primary hover:underline">
              Open support desk →
            </Link>
          </CardContent>
        </Card>
      </div>
    </>
  );
}

function Kpi({
  icon: Icon,
  label,
  value,
  hint,
  alert,
  href,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  hint: string;
  alert?: boolean;
  /** Makes the whole tile a link to the list behind the number. */
  href?: string;
}) {
  const card = (
    <Card className={href ? "h-full transition-colors hover:border-primary/50" : undefined}>
      <CardContent className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <p className="text-sm text-muted-foreground">{label}</p>
          <p className="font-heading text-2xl font-bold tabular-nums tracking-tight">{value}</p>
          <p className={alert ? "text-xs font-semibold text-primary" : "text-xs text-muted-foreground"}>
            {alert && <AlertTriangle className="mr-1 inline size-3" aria-hidden />}
            {hint}
          </p>
        </div>
        <div className="rounded-lg bg-zinc-900 p-2.5 text-primary shadow-sm dark:bg-zinc-800">
          <Icon className="size-5" />
        </div>
      </CardContent>
    </Card>
  );
  return href ? (
    <Link href={href} className="block rounded-xl focus-visible:outline-2 focus-visible:outline-primary">
      {card}
    </Link>
  ) : (
    card
  );
}
