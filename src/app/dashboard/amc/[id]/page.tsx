import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { branchName, CAN } from "@/lib/constants";
import { formatDate, formatNumber, formatPKR } from "@/lib/format";
import type { AmcContract } from "@/lib/types";
import { PageHeader } from "@/components/app/page-header";
import { HistoryLink } from "@/components/app/history-link";
import { Bone } from "@/components/app/skeletons";
import { BrandBadge } from "@/components/app/brand";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { AmcDialog } from "../amc-dialog";
import { AmcPhaseBadge, amcPhase } from "../amc-status";
import { AddVisitForm, VisitList, type VisitRow } from "../visit-list";
import { ContractActions, ContractForm } from "./contract-forms";

export const metadata: Metadata = { title: "AMC Contract" };

export default function AmcContractPage(props: PageProps<"/dashboard/amc/[id]">) {
  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <Link href="/dashboard/amc?view=contracts" className={buttonVariants({ variant: "ghost" })}>
        <ArrowLeft /> All contracts
      </Link>
      <Suspense
        fallback={
          <div className="grid gap-4 md:grid-cols-2" aria-busy="true" aria-label="Loading contract">
            <Bone className="h-72" />
            <Bone className="h-72" />
          </div>
        }
      >
        <ContractContent {...props} />
      </Suspense>
    </div>
  );
}

/** Whole months between two dates (for offering the same term on renewal). */
function termMonths(start: string, end: string) {
  const s = new Date(`${start}T00:00:00Z`);
  const e = new Date(`${end}T00:00:00Z`);
  e.setUTCDate(e.getUTCDate() + 1);
  return Math.max(1, (e.getUTCFullYear() - s.getUTCFullYear()) * 12 + e.getUTCMonth() - s.getUTCMonth());
}

async function ContractContent({ params }: PageProps<"/dashboard/amc/[id]">) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const profile = await requireProfile();
  const supabase = await createClient();

  const [{ data }, { data: visitRows }, { data: next }, { data: staff }] = await Promise.all([
    supabase.from("amc_contracts").select("*, project:projects(id, project_no)").eq("id", id).maybeSingle(),
    supabase.from("amc_visits").select("*").eq("contract_id", id).order("due_on").order("visit_no"),
    supabase.from("amc_contracts").select("id, contract_no").eq("renewed_from", id).maybeSingle(),
    supabase.from("profiles").select("id, full_name, role, branch_id"),
  ]);
  if (!data) notFound();

  // The contract this one renews (a self-link the data API won't embed, so fetched on its own).
  const { data: previous } = data.renewed_from
    ? await supabase.from("amc_contracts").select("id, contract_no").eq("id", data.renewed_from).maybeSingle()
    : { data: null };
  const c = { ...data, previous } as AmcContract & { project: { id: string; project_no: string } | null; previous: { id: string; contract_no: string } | null };
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Karachi" });
  const phase = amcPhase(c, today);
  const names = new Map((staff ?? []).map((s) => [s.id as string, s.full_name as string]));
  const people = (staff ?? []).map((s) => ({ id: s.id, name: s.full_name as string, branch_id: s.branch_id, role: s.role as string }));
  const visits: VisitRow[] = (visitRows ?? []).map((v) => ({
    ...v,
    doneBy: v.done_by ? names.get(v.done_by) ?? null : null,
    // Bounds for rescheduling within the term.
    contract: { contract_no: c.contract_no, customer_name: c.customer_name, phone: c.phone, site_address: c.site_address, start_date: c.start_date, end_date: c.end_date },
  }));
  const done = visits.filter((v) => v.status === "done").length;
  const skipped = visits.filter((v) => v.status === "skipped").length;
  const isActive = c.status === "active";
  const canSell = CAN.amc.includes(profile.role);
  const canRun = CAN.amcVisits.includes(profile.role) && isActive;
  const isManager = ["super_admin", "branch_manager"].includes(profile.role);
  const nextStart = new Date(`${c.end_date}T00:00:00Z`);
  nextStart.setUTCDate(nextStart.getUTCDate() + 1);

  return (
    <>
      <PageHeader title={c.customer_name} description={`${c.contract_no} · ${branchName(c.branch_id)} branch · ${formatDate(c.start_date)} – ${formatDate(c.end_date)}`}>
        <BrandBadge brand={c.brand} />
        {CAN.audit.includes(profile.role) && <HistoryLink id={c.id} />}
        <AmcPhaseBadge phase={phase} renewed={!!next} />
        {canSell && !next && c.status === "active" && (
          <AmcDialog
            renewal={{
              id: c.id,
              contractNo: c.contract_no,
              projectId: c.project_id,
              branchId: c.branch_id,
              brand: c.brand,
              customerName: c.customer_name,
              phone: c.phone,
              siteAddress: c.site_address,
              systemKw: c.system_kw,
              startDate: nextStart.toISOString().slice(0, 10),
              months: termMonths(c.start_date, c.end_date),
              visitsPerYear: c.visits_per_year,
              fee: Number(c.fee_pkr),
              scope: c.scope,
            }}
            isSuperAdmin={profile.role === "super_admin"}
            defaultBranchId={c.branch_id}
            today={today}
            trigger={phase === "expiring" || phase === "expired" ? "button" : "outline"}
          />
        )}
        {(canSell || isManager) && (
          <ContractActions id={c.id} canCancel={canSell && isActive} canDelete={isManager && done === 0} />
        )}
      </PageHeader>

      {c.status === "cancelled" && (
        <p className="rounded-lg border bg-muted p-3 text-sm">
          Cancelled {formatDate(c.cancelled_at)}{c.cancel_reason ? `: ${c.cancel_reason}` : ""}
        </p>
      )}
      {(next || c.previous) && (
        <p className="text-sm text-muted-foreground">
          {c.previous && (
            <>
              Renews{" "}
              <Link href={`/dashboard/amc/${c.previous.id}`} className="font-mono text-primary hover:underline">{c.previous.contract_no}</Link>
              {next ? " · " : ""}
            </>
          )}
          {next && (
            <>
              Renewed as{" "}
              <Link href={`/dashboard/amc/${next.id}`} className="font-mono text-primary hover:underline">{next.contract_no}</Link>
            </>
          )}
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader>
            <CardTitle>Visits</CardTitle>
            <CardDescription>
              {done} done · {visits.length - done - skipped} to go{skipped ? ` · ${skipped} skipped` : ""} · {c.visits_per_year} a year
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <VisitList visits={visits} staff={people.filter((p) => p.branch_id === c.branch_id)} canRun={canRun} canReopen={isManager && isActive} today={today} />
            {canRun && <AddVisitForm contractId={c.id} min={c.start_date} max={c.end_date} />}
          </CardContent>
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Contract</CardTitle>
            <CardDescription>
              {c.project ? (
                <>
                  Covers project{" "}
                  <Link href={`/dashboard/projects/${c.project.id}`} className="font-mono text-primary hover:underline">{c.project.project_no}</Link>
                </>
              ) : (
                "Walk-in customer (system not installed by us)"
              )}
              {c.system_kw ? ` · ${formatNumber(c.system_kw, 2)} kWp` : ""}
              {Number(c.fee_pkr) > 0 ? ` · fee ${formatPKR(c.fee_pkr)}${c.fee_received_on ? ` received ${formatDate(c.fee_received_on)}` : " not received yet"}` : ""}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ContractForm contract={c} editable={canSell && isActive} today={today} />
          </CardContent>
        </Card>
      </div>
    </>
  );
}
