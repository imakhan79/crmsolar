import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { requireProfile, resolveBranchFilter } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { AMC_RENEWAL_DAYS, brandFromCode, brandName, branchName, CAN } from "@/lib/constants";
import { formatDate, formatNumber, formatPKR } from "@/lib/format";
import type { AmcContract, AmcVisitStatus } from "@/lib/types";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/app/page-header";
import { TableSkeleton } from "@/components/app/skeletons";
import { BranchFilter } from "@/components/app/branch-filter";
import { BrandFilter } from "@/components/app/brand-filter";
import { BrandBadge } from "@/components/app/brand";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AmcDialog } from "./amc-dialog";
import { AmcPhaseBadge, amcPhase } from "./amc-status";
import { VisitList, type VisitRow } from "./visit-list";

export const metadata: Metadata = { title: "AMC Contracts" };

// The title and a skeleton are part of the prefetched shell; the live, per-user (RLS-filtered)
// data streams in behind Suspense.
export default function AmcPage(props: PageProps<"/dashboard/amc">) {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="AMC Contracts & Visits" description="Loading…" />
          <TableSkeleton />
        </>
      }
    >
      <AmcContent {...props} />
    </Suspense>
  );
}

const VIEWS = [
  { value: "visits", label: "Visits due" },
  { value: "renewals", label: "Renewals" },
  { value: "contracts", label: "All contracts" },
] as const;

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

async function AmcContent({ searchParams }: PageProps<"/dashboard/amc">) {
  const profile = await requireProfile();
  const sp = await searchParams;
  const branchId = resolveBranchFilter(profile, sp.branch);
  const brand = brandFromCode(sp.brand);
  const view = VIEWS.find((v) => v.value === sp.view)?.value ?? "visits";
  const supabase = await createClient();
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Karachi" });
  const horizon = addDays(today, 30);

  let cq = supabase.from("amc_contracts").select("*, visits:amc_visits(status)").order("end_date", { ascending: true }).limit(1000);
  let vq = supabase
    .from("amc_visits")
    .select("id, contract_id, branch_id, visit_no, due_on, status, assigned_to, done_on, notes, contract:amc_contracts!inner(contract_no, customer_name, phone, site_address, start_date, end_date, status, brand)")
    .eq("status", "scheduled")
    .eq("contract.status", "active")
    .lte("due_on", horizon)
    .order("due_on")
    .limit(300);
  let pq = supabase.from("projects").select("id, project_no, customer_name, branch_id, brand").order("created_at", { ascending: false }).limit(500);
  if (branchId) {
    cq = cq.eq("branch_id", branchId);
    vq = vq.eq("branch_id", branchId);
    pq = pq.eq("branch_id", branchId);
  }
  if (brand) {
    cq = cq.eq("brand", brand);
    vq = vq.eq("brand", brand);
    pq = pq.eq("brand", brand);
  }
  const [{ data: contractRows }, { data: visitRows }, { data: projects }, { data: staff }] = await Promise.all([
    cq,
    vq,
    CAN.amc.includes(profile.role) ? pq : Promise.resolve({ data: [] as { id: string; project_no: string; customer_name: string; branch_id: number; brand: AmcContract["brand"] }[] }),
    supabase.from("profiles").select("id, full_name, role, branch_id").eq("is_active", true),
  ]);

  const contracts = (contractRows ?? []) as (AmcContract & { visits: { status: AmcVisitStatus }[] })[];
  const renewedIds = new Set(contracts.map((c) => c.renewed_from).filter(Boolean) as string[]);
  const renewalsDue = contracts.filter((c) => {
    const phase = amcPhase(c, today);
    // Ending soon, or ended in the last 90 days, and not renewed yet.
    return !renewedIds.has(c.id) && (phase === "expiring" || (phase === "expired" && c.end_date >= addDays(today, -90)));
  });
  const visits: VisitRow[] = (visitRows ?? []).map((v) => ({
    ...v,
    doneBy: null,
    contract: v.contract as unknown as VisitRow["contract"],
  }));
  const overdue = visits.filter((v) => v.due_on < today).length;
  const thisWeek = visits.filter((v) => v.due_on >= today && v.due_on <= addDays(today, 7)).length;
  const active = contracts.filter((c) => ["active", "expiring", "upcoming"].includes(amcPhase(c, today))).length;
  const people = (staff ?? []).map((s) => ({ id: s.id, name: s.full_name as string, branch_id: s.branch_id, role: s.role as string }));

  const href = (v: string) => {
    const p = new URLSearchParams();
    for (const k of ["branch", "brand"] as const) if (typeof sp[k] === "string") p.set(k, sp[k] as string);
    if (v !== "visits") p.set("view", v);
    return `/dashboard/amc${p.size ? `?${p}` : ""}`;
  };
  const list = view === "renewals" ? renewalsDue : contracts;

  return (
    <>
      <PageHeader
        title="AMC Contracts & Visits"
        description={`${brandName(brand)} · ${branchId ? branchName(branchId) : "all branches"} · annual maintenance: scheduled cleanings and inspections, and renewals`}
      >
        <BrandFilter />
        {profile.role === "super_admin" && <BranchFilter value={typeof sp.branch === "string" ? sp.branch : null} />}
        {CAN.amc.includes(profile.role) && (
          <AmcDialog
            projects={(projects ?? []).map((p) => ({
              id: p.id,
              label: `${p.customer_name} · ${p.project_no}${branchId ? "" : ` · ${branchName(p.branch_id)}`}${brand ? "" : ` · ${brandName(p.brand)}`}`,
            }))}
            isSuperAdmin={profile.role === "super_admin"}
            defaultBranchId={branchId ?? profile.branch_id ?? 1}
            today={today}
          />
        )}
      </PageHeader>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Active contracts" value={formatNumber(active)} />
        <Stat label="Visits overdue" value={formatNumber(overdue)} alert={overdue > 0} />
        <Stat label="Visits due in 7 days" value={formatNumber(thisWeek)} />
        <Stat label={`Renewals due (${AMC_RENEWAL_DAYS} days)`} value={formatNumber(renewalsDue.length)} alert={renewalsDue.length > 0} />
      </div>

      <div className="inline-flex flex-wrap self-start rounded-lg border p-0.5">
        {VIEWS.map((v) => (
          <Link
            key={v.value}
            href={href(v.value)}
            className={cn(
              "rounded-md px-3 py-1 text-sm transition-colors",
              view === v.value ? "bg-primary font-medium text-primary-foreground" : "text-muted-foreground hover:text-foreground"
            )}
          >
            {v.label}
            {v.value === "renewals" && renewalsDue.length > 0 ? ` (${renewalsDue.length})` : ""}
          </Link>
        ))}
      </div>

      {view === "visits" ? (
        <VisitList
          visits={visits}
          staff={people}
          canRun={CAN.amcVisits.includes(profile.role)}
          canReopen={false}
          today={today}
          showContract
          empty="No visits overdue or due in the next 30 days."
        />
      ) : (
        <Card className="overflow-x-auto p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Contract</TableHead>
                <TableHead>Customer</TableHead>
                {!brand && <TableHead>Company</TableHead>}
                {!branchId && <TableHead>Branch</TableHead>}
                <TableHead>Term</TableHead>
                <TableHead className="text-right">Visits done</TableHead>
                <TableHead className="text-right">Fee</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.length === 0 && (
                <TableRow>
                  <TableCell colSpan={8} className="py-8 text-center text-muted-foreground">
                    {view === "renewals" ? "No contracts due for renewal." : "No AMC contracts yet."}
                  </TableCell>
                </TableRow>
              )}
              {list.map((c) => {
                const done = c.visits.filter((v) => v.status === "done").length;
                const counted = c.visits.filter((v) => v.status !== "skipped").length;
                return (
                  <TableRow key={c.id}>
                    <TableCell>
                      <Link href={`/dashboard/amc/${c.id}`} className="font-mono text-xs font-medium text-primary hover:underline">
                        {c.contract_no}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <div className="font-medium">{c.customer_name}</div>
                      <div className="text-xs text-muted-foreground">{c.project_id ? "Our installation" : "Walk-in"}{c.system_kw ? ` · ${formatNumber(c.system_kw, 2)} kWp` : ""}</div>
                    </TableCell>
                    {!brand && <TableCell><BrandBadge brand={c.brand} /></TableCell>}
                    {!branchId && <TableCell>{branchName(c.branch_id)}</TableCell>}
                    <TableCell className="text-sm">{formatDate(c.start_date)} – {formatDate(c.end_date)}</TableCell>
                    <TableCell className="text-right tabular-nums">{done} / {counted}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatPKR(c.fee_pkr)}
                      {Number(c.fee_pkr) > 0 && !c.fee_received_on && <div className="text-xs text-primary">not received</div>}
                    </TableCell>
                    <TableCell><AmcPhaseBadge phase={amcPhase(c, today)} renewed={renewedIds.has(c.id)} /></TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Card>
      )}
    </>
  );
}

function Stat({ label, value, alert }: { label: string; value: string; alert?: boolean }) {
  return (
    <Card>
      <CardContent className="space-y-1">
        <p className="text-sm text-muted-foreground">{label}</p>
        <p className={alert ? "font-heading text-2xl font-bold tabular-nums text-primary" : "font-heading text-2xl font-bold tabular-nums"}>{value}</p>
      </CardContent>
    </Card>
  );
}
