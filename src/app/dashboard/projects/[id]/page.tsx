import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { branchName, CAN, INSTALLATION_STAGES, NET_METERING_STAGES, labelOf } from "@/lib/constants";
import { formatDate, formatDateTime, formatNumber } from "@/lib/format";
import type { AmcContract, InstallationStage, NetMeteringStage, Project } from "@/lib/types";
import { PageHeader } from "@/components/app/page-header";
import { HistoryLink } from "@/components/app/history-link";
import { Bone } from "@/components/app/skeletons";
import { BrandBadge } from "@/components/app/brand";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ProjectPaymentsPanel, type ProjectPaymentRow } from "./project-money";
import { AmcDialog } from "../../amc/amc-dialog";
import { AmcPhaseBadge, amcPhase } from "../../amc/amc-status";

export const metadata: Metadata = { title: "Project" };

// The back link and a skeleton are part of the prefetched shell; the project (RLS-filtered)
// streams in behind Suspense.
export default function ProjectPage(props: PageProps<"/dashboard/projects/[id]">) {
  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <Link href="/dashboard/projects" className={buttonVariants({ variant: "ghost" })}>
        <ArrowLeft /> All projects
      </Link>
      <Suspense
        fallback={
          <div className="grid gap-4 md:grid-cols-2" aria-busy="true" aria-label="Loading project">
            <Bone className="h-64" />
            <Bone className="h-64" />
          </div>
        }
      >
        <ProjectContent {...props} />
      </Suspense>
    </div>
  );
}

async function ProjectContent({ params }: PageProps<"/dashboard/projects/[id]">) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const profile = await requireProfile();
  const supabase = await createClient();

  const [{ data }, { data: paymentRows }, { data: logRows }, { data: people }, { data: amcRows }] = await Promise.all([
    supabase.from("projects").select("*, proposal:proposals(id, proposal_no)").eq("id", id).maybeSingle(),
    supabase
      .from("project_payments")
      .select("id, amount_pkr, paid_on, method, stage, reference, created_by")
      .eq("project_id", id)
      .order("paid_on")
      .order("created_at"),
    supabase.from("project_stage_log").select("id, track, stage, entered_at, changed_by").eq("project_id", id).order("entered_at", { ascending: false }),
    supabase.from("profiles").select("id, full_name"),
    supabase.from("amc_contracts").select("id, contract_no, status, start_date, end_date, renewed_from, visits:amc_visits(status, due_on)").eq("project_id", id).order("start_date", { ascending: false }),
  ]);
  if (!data) notFound();

  const p = data as Project & { proposal: { id: string; proposal_no: string } | null };
  const names = new Map((people ?? []).map((x) => [x.id as string, x.full_name as string]));
  const payments: ProjectPaymentRow[] = (paymentRows ?? []).map((r) => ({
    id: r.id,
    amount_pkr: Number(r.amount_pkr),
    paid_on: r.paid_on,
    method: r.method,
    stage: r.stage,
    reference: r.reference,
    by: r.created_by ? names.get(r.created_by) ?? null : null,
  }));
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Karachi" });
  const amcs = (amcRows ?? []) as (Pick<AmcContract, "id" | "contract_no" | "status" | "start_date" | "end_date" | "renewed_from"> & {
    visits: { status: string; due_on: string }[];
  })[];
  const renewedAmc = new Set(amcs.map((a) => a.renewed_from).filter(Boolean) as string[]);

  const details: [string, React.ReactNode][] = [
    [
      "Lead",
      p.lead_id ? (
        <Link href={`/dashboard/leads/${p.lead_id}`} className="text-primary hover:underline">
          Sales history
        </Link>
      ) : (
        "—"
      ),
    ],
    ["Phone", p.phone ?? "—"],
    ["Site address", p.site_address ?? "—"],
    ["DISCO", p.disco],
    ["Reference no.", p.utility_ref ? <span className="font-mono">{p.utility_ref}</span> : "—"],
    ["System", `${formatNumber(p.system_kw, 2)} kWp`],
    ["Started", formatDate(p.start_date)],
    ["Commissioned", p.commissioned_at ? formatDate(p.commissioned_at) : "—"],
    ["Engineer", p.engineer_id ? names.get(p.engineer_id) ?? "—" : "—"],
    ["Net metering coordinator", p.coordinator_id ? names.get(p.coordinator_id) ?? "—" : "—"],
    [
      "Quotation",
      p.proposal ? (
        <Link href={`/dashboard/proposals/${p.proposal.id}`} className="font-mono text-primary hover:underline">
          {p.proposal.proposal_no}
        </Link>
      ) : (
        "—"
      ),
    ],
  ];

  return (
    <>
      <PageHeader title={p.customer_name} description={`${p.project_no} · ${branchName(p.branch_id)} branch`}>
        <BrandBadge brand={p.brand} />
        {CAN.audit.includes(profile.role) && <HistoryLink id={p.id} />}
        <Badge variant="outline">{labelOf(INSTALLATION_STAGES, p.installation_stage as InstallationStage)}</Badge>
        {p.net_metering_stage && <Badge variant="secondary">NM: {labelOf(NET_METERING_STAGES, p.net_metering_stage as NetMeteringStage)}</Badge>}
      </PageHeader>

      <div className="grid gap-4 md:grid-cols-2">
        <ProjectPaymentsPanel
          projectId={p.id}
          contractValue={Number(p.contract_value_pkr)}
          payments={payments}
          canEdit={CAN.projectPayments.includes(profile.role)}
          canManage={["super_admin", "branch_manager"].includes(profile.role)}
          today={today}
        />
        <Card>
          <CardHeader>
            <CardTitle>Project details</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
              {details.map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-muted-foreground">{k}</dt>
                  <dd className="min-w-0 break-words">{v}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-4 text-xs text-muted-foreground">
              Milestones and team are changed on the{" "}
              <Link href="/dashboard/projects" className="text-primary hover:underline">installation tracker</Link>.
            </p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle>Maintenance (AMC)</CardTitle>
          {CAN.amc.includes(profile.role) && (
            <AmcDialog
              presetProject={{ id: p.id, label: `${p.customer_name} · ${p.project_no} · ${formatNumber(p.system_kw, 2)} kWp` }}
              isSuperAdmin={profile.role === "super_admin"}
              defaultBranchId={p.branch_id}
              today={today}
              trigger="outline"
            />
          )}
        </CardHeader>
        <CardContent>
          {amcs.length === 0 ? (
            <p className="text-sm text-muted-foreground">No maintenance contract for this installation.</p>
          ) : (
            <ul className="divide-y text-sm">
              {amcs.map((a) => {
                const nextVisit = a.visits.filter((v) => v.status === "scheduled").map((v) => v.due_on).sort()[0];
                const done = a.visits.filter((v) => v.status === "done").length;
                return (
                  <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <div>
                      <Link href={`/dashboard/amc/${a.id}`} className="font-mono text-xs font-medium text-primary hover:underline">{a.contract_no}</Link>
                      <span className="text-muted-foreground"> · {formatDate(a.start_date)} – {formatDate(a.end_date)} · {done} of {a.visits.filter((v) => v.status !== "skipped").length} visits done</span>
                      {nextVisit && a.status === "active" && <span className="text-muted-foreground"> · next {formatDate(nextVisit)}</span>}
                    </div>
                    <AmcPhaseBadge phase={amcPhase(a, today)} renewed={renewedAmc.has(a.id)} />
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Stage history</CardTitle>
        </CardHeader>
        <CardContent>
          {(logRows ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">No stage changes yet.</p>
          ) : (
            <ul className="divide-y text-sm">
              {(logRows ?? []).map((l) => (
                <li key={l.id} className="flex flex-wrap justify-between gap-2 py-1.5">
                  <span>
                    <span className="text-muted-foreground">{l.track === "installation" ? "Installation" : "Net metering"}:</span>{" "}
                    {l.track === "installation"
                      ? labelOf(INSTALLATION_STAGES, l.stage as InstallationStage)
                      : labelOf(NET_METERING_STAGES, l.stage as NetMeteringStage)}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {l.changed_by ? `${names.get(l.changed_by) ?? "—"} · ` : ""}
                    {formatDateTime(l.entered_at)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </>
  );
}
