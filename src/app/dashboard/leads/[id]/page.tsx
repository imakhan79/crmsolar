import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, FilePlus2 } from "lucide-react";
import { requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { branchName, CAN, CONNECTION_TYPES, FOLLOWUP_KINDS, labelOf, leadStageLabel } from "@/lib/constants";
import { daysSince, formatDate, formatDateTime, formatNumber, formatPKR, nowMs } from "@/lib/format";
import { TONE } from "@/lib/tones";
import type { FollowUp, FollowUpKind, Lead, ProposalStatus } from "@/lib/types";
import { PageHeader } from "@/components/app/page-header";
import { HistoryLink } from "@/components/app/history-link";
import { Bone } from "@/components/app/skeletons";
import { BrandBadge } from "@/components/app/brand";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ProposalStatusBadge } from "../../proposals/status-badge";
import { ScheduleSurveyDialog } from "../../surveys/schedule-survey-dialog";
import { LeadActions } from "./lead-actions";

export const metadata: Metadata = { title: "Lead" };

export default function LeadPage(props: PageProps<"/dashboard/leads/[id]">) {
  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <Link href="/dashboard/leads" className={buttonVariants({ variant: "ghost" })}>
        <ArrowLeft /> Leads & pipeline
      </Link>
      <Suspense
        fallback={
          <div className="grid gap-4 lg:grid-cols-3" aria-busy="true" aria-label="Loading lead">
            <Bone className="h-80 lg:col-span-2" />
            <Bone className="h-80" />
          </div>
        }
      >
        <LeadContent {...props} />
      </Suspense>
    </div>
  );
}

async function LeadContent({ params }: PageProps<"/dashboard/leads/[id]">) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const profile = await requireProfile();
  const supabase = await createClient();

  const [{ data }, { data: followUps }, { data: surveys }, { data: proposals }, { data: projects }, { data: account }, { data: people }] =
    await Promise.all([
      supabase.from("leads").select("*").eq("id", id).maybeSingle(),
      supabase.from("follow_ups").select("*").eq("lead_id", id).order("due_at", { ascending: false }).limit(200),
      supabase
        .from("site_surveys")
        .select("id, status, scheduled_at, surveyor_id, roof_type, shadow_free_sqft, engineering_signoff")
        .eq("lead_id", id)
        .order("scheduled_at", { ascending: false }),
      supabase
        .from("proposals")
        .select("id, proposal_no, status, superseded_at, system_kw, total_pkr, created_at")
        .eq("lead_id", id)
        .order("created_at", { ascending: false }),
      supabase.from("projects").select("id, project_no, system_kw, installation_stage, contract_value_pkr, paid_pkr").eq("lead_id", id),
      supabase.from("accounts").select("id, name").eq("lead_id", id).maybeSingle(),
      supabase.from("profiles").select("id, full_name, role, branch_id, is_active"),
    ]);
  if (!data) notFound();

  const lead = data as Lead;
  const names = new Map((people ?? []).map((p) => [p.id as string, p.full_name as string]));
  const rows = (followUps ?? []) as FollowUp[];
  const open = rows.filter((r) => !r.done_at).sort((a, b) => a.due_at.localeCompare(b.due_at));
  const history = rows.filter((r) => r.done_at);
  const closed = lead.stage === "closed_won" || lead.stage === "lost";
  const staff = (people ?? [])
    .filter((p) => p.is_active && CAN.followUps.includes(p.role))
    .map((p) => ({ id: p.id, full_name: p.full_name as string, branch_id: p.branch_id, role: p.role as string }));
  const engineers = (people ?? []).filter((p) => p.is_active && ["engineer", "branch_manager"].includes(p.role));
  const now = nowMs();

  const details: [string, React.ReactNode][] = [
    ["Phone", <a key="p" href={`tel:${lead.phone}`} className="hover:text-primary">{lead.phone}</a>],
    ["Email", lead.email ?? "—"],
    ["Address", [lead.address, lead.city].filter(Boolean).join(", ") || "—"],
    ["DISCO", lead.disco],
    ["Reference no.", lead.utility_ref ? <span key="r" className="font-mono">{lead.utility_ref}</span> : "—"],
    ["Connection", `${labelOf(CONNECTION_TYPES, lead.connection_type)}${lead.sanctioned_load_kw ? ` · ${formatNumber(lead.sanctioned_load_kw, 1)} kW sanctioned` : ""}`],
    ["Monthly bill", lead.monthly_bill_pkr ? formatPKR(lead.monthly_bill_pkr) : "—"],
    ["Estimated value", formatPKR(lead.estimated_value_pkr)],
    ["Source", lead.source ?? "—"],
    ...(lead.products_interest ? ([["Products wanted", lead.products_interest]] as [string, React.ReactNode][]) : []),
    ["Owner", lead.assigned_to ? names.get(lead.assigned_to) ?? "—" : "Unassigned"],
    ["Created", formatDate(lead.created_at)],
  ];

  return (
    <>
      <PageHeader
        title={lead.customer_name}
        description={`${branchName(lead.branch_id)} branch · ${leadStageLabel(lead.stage)} for ${daysSince(lead.stage_changed_at, now)} days`}
      >
        <BrandBadge brand={lead.brand} />
        {CAN.audit.includes(profile.role) && <HistoryLink id={lead.id} />}
        <Badge className={lead.stage === "closed_won" ? TONE.done : lead.stage === "lost" ? TONE.muted : TONE.active}>{leadStageLabel(lead.stage)}</Badge>
        <LeadActions
          lead={lead}
          canEdit={CAN.editLeads.includes(profile.role)}
          canFollowUp={CAN.followUps.includes(profile.role)}
          canConvert={CAN.trade.includes(profile.role) && !account && !closed}
          staff={staff}
          currentUserId={profile.id}
          agentName={profile.full_name}
        />
      </PageHeader>

      {lead.stage === "lost" && lead.lost_reason && (
        <p className="rounded-lg border bg-muted p-3 text-sm">Lost: {lead.lost_reason}</p>
      )}
      {(account || (projects ?? []).length > 0) && (
        <div className="flex flex-wrap gap-3 text-sm">
          {(projects ?? []).map((p) => (
            <Link key={p.id} href={`/dashboard/projects/${p.id}`} className="rounded-lg border bg-card px-3 py-2 hover:border-primary/50">
              Project <span className="font-mono">{p.project_no}</span> · {formatNumber(p.system_kw, 2)} kWp · received {formatPKR(p.paid_pkr)} of{" "}
              {formatPKR(p.contract_value_pkr)}
            </Link>
          ))}
          {account && (
            <Link href={`/dashboard/orders?account=${account.id}`} className="rounded-lg border bg-card px-3 py-2 hover:border-primary/50">
              Trade account: <span className="font-medium">{account.name}</span> · view orders
            </Link>
          )}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
              <CardTitle>Quotations</CardTitle>
              {CAN.editProposals.includes(profile.role) && !closed && (
                <Link href={`/dashboard/proposals/new?lead=${lead.id}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
                  <FilePlus2 /> New quotation
                </Link>
              )}
            </CardHeader>
            <CardContent>
              {(proposals ?? []).length === 0 ? (
                <p className="text-sm text-muted-foreground">No quotation yet.</p>
              ) : (
                <ul className="divide-y text-sm">
                  {(proposals ?? []).map((p) => (
                    <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <div className={p.superseded_at ? "text-muted-foreground" : undefined}>
                        <Link href={`/dashboard/proposals/${p.id}`} className="font-mono text-xs font-medium text-primary hover:underline">
                          {p.proposal_no}
                        </Link>
                        {" · "}
                        {formatNumber(p.system_kw, 2)} kWp · {formatPKR(p.total_pkr)} · {formatDate(p.created_at)}
                      </div>
                      {p.superseded_at ? <Badge className={TONE.muted}>Superseded</Badge> : <ProposalStatusBadge status={p.status as ProposalStatus} />}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
              <CardTitle>Site surveys</CardTitle>
              {CAN.editSurveys.includes(profile.role) && !closed && (
                <ScheduleSurveyDialog
                  leads={[{ id: lead.id, label: lead.customer_name, branch_id: lead.branch_id }]}
                  engineers={engineers.map((e) => ({ id: e.id, name: e.full_name as string, branch_id: e.branch_id }))}
                />
              )}
            </CardHeader>
            <CardContent>
              {(surveys ?? []).length === 0 ? (
                <p className="text-sm text-muted-foreground">No survey yet.</p>
              ) : (
                <ul className="divide-y text-sm">
                  {(surveys ?? []).map((s) => (
                    <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <div>
                        <Link href={`/dashboard/surveys/${s.id}`} className="font-medium text-primary hover:underline">
                          {formatDateTime(s.scheduled_at)}
                        </Link>
                        <span className="text-muted-foreground">
                          {" · "}
                          {s.surveyor_id ? names.get(s.surveyor_id) ?? "—" : "no surveyor"}
                          {s.shadow_free_sqft ? ` · ${formatNumber(s.shadow_free_sqft)} sq ft shadow-free` : ""}
                        </span>
                      </div>
                      <div className="flex gap-1">
                        <Badge className={s.status === "completed" ? TONE.neutral : s.status === "cancelled" ? TONE.muted : TONE.active}>
                          {s.status === "completed" ? "Completed" : s.status === "cancelled" ? "Cancelled" : "Scheduled"}
                        </Badge>
                        {s.engineering_signoff && <Badge className={TONE.done}>Signed off</Badge>}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Follow-ups & activity</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {open.length > 0 && (
                <ul className="space-y-1.5 text-sm">
                  {open.map((f) => {
                    const overdue = new Date(f.due_at).getTime() < now;
                    return (
                      <li key={f.id} className="flex flex-wrap items-center gap-2">
                        <Badge className={overdue ? TONE.danger : TONE.active}>{overdue ? "Overdue" : "Next"}</Badge>
                        <span>
                          {labelOf(FOLLOWUP_KINDS, f.kind as FollowUpKind)} · {formatDateTime(f.due_at)}
                          {f.assigned_to ? ` · ${names.get(f.assigned_to) ?? "—"}` : ""}
                          {f.note ? <span className="text-muted-foreground"> · {f.note}</span> : null}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
              {!closed && open.length === 0 && <p className="text-sm font-medium text-primary">No follow-up scheduled. Use Follow-ups above to book one.</p>}
              {history.length === 0 ? (
                <p className="text-sm text-muted-foreground">No activity recorded yet.</p>
              ) : (
                <ol className="relative space-y-3 border-l pl-4 text-sm">
                  {history.map((f) => (
                    <li key={f.id}>
                      <span className="absolute -left-1.5 mt-1.5 size-3 rounded-full border-2 border-background bg-zinc-400" aria-hidden />
                      <div className="font-medium">
                        {labelOf(FOLLOWUP_KINDS, f.kind as FollowUpKind)}
                        <span className="font-normal text-muted-foreground">
                          {" · "}
                          {formatDateTime(f.done_at)}
                          {f.done_by ? ` · ${names.get(f.done_by) ?? "—"}` : ""}
                        </span>
                      </div>
                      {f.outcome && <p className="text-muted-foreground">{f.outcome}</p>}
                      {!f.outcome && f.note && <p className="text-muted-foreground">{f.note}</p>}
                    </li>
                  ))}
                </ol>
              )}
            </CardContent>
          </Card>
        </div>

        <Card className="self-start">
          <CardHeader>
            <CardTitle>Details</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
              {details.map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-muted-foreground">{k}</dt>
                  <dd className="min-w-0 break-words">{v}</dd>
                </div>
              ))}
            </dl>
            {lead.notes && (
              <div className="rounded-lg bg-muted/60 p-3 text-sm">
                <div className="mb-0.5 text-xs text-muted-foreground">Notes</div>
                {lead.notes}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
