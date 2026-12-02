import type { Metadata } from "next";
import { requireProfile, resolveBranchFilter } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { branchName, CAN } from "@/lib/constants";
import type { FollowUpKind, Lead } from "@/lib/types";
import { PageHeader } from "@/components/app/page-header";
import { BranchFilter } from "@/components/app/branch-filter";
import { LeadsBoard } from "./leads-board";
import { NewLeadDialog } from "./new-lead-dialog";

// Live, per-user CRM data (RLS-filtered): loads per request, not prerendered for instant navigation.
export const instant = false;

export const metadata: Metadata = { title: "Leads & Pipeline" };

export default async function LeadsPage({ searchParams }: PageProps<"/dashboard/leads">) {
  const profile = await requireProfile();
  const sp = await searchParams;
  const branchId = resolveBranchFilter(profile, sp.branch);
  const supabase = await createClient();

  let q = supabase.from("leads").select("*").order("stage_changed_at", { ascending: false });
  if (branchId) q = q.eq("branch_id", branchId);
  let fq = supabase.from("follow_ups").select("lead_id, kind, due_at").is("done_at", null).order("due_at");
  if (branchId) fq = fq.eq("branch_id", branchId);
  const [{ data: leads }, { data: people }, { data: openFollowUps }] = await Promise.all([
    q,
    supabase.from("profiles").select("id, full_name, branch_id, role, is_active"),
    fq,
  ]);

  const names = Object.fromEntries((people ?? []).map((p) => [p.id, p.full_name]));
  // Earliest open follow-up per lead (rows are sorted by due date).
  const nextFollowUp: Record<string, { kind: FollowUpKind; due_at: string }> = {};
  for (const f of openFollowUps ?? []) if (!nextFollowUp[f.lead_id]) nextFollowUp[f.lead_id] = { kind: f.kind, due_at: f.due_at };
  const staff = (people ?? [])
    .filter((p) => p.is_active && CAN.followUps.includes(p.role))
    .map((p) => ({ id: p.id, full_name: p.full_name, branch_id: p.branch_id, role: p.role }));
  const canEdit = CAN.editLeads.includes(profile.role) || profile.role === "engineer";

  return (
    <>
      <PageHeader
        title="Lead & Sales Pipeline"
        description={`${branchId ? branchName(branchId) : "All branches"} · drag cards between stages · proposals win leads`}
      >
        {profile.role === "super_admin" && <BranchFilter value={typeof sp.branch === "string" ? sp.branch : null} />}
        {CAN.editLeads.includes(profile.role) && (
          <NewLeadDialog isSuperAdmin={profile.role === "super_admin"} defaultBranchId={branchId ?? profile.branch_id} />
        )}
      </PageHeader>
      <LeadsBoard
        initialLeads={(leads ?? []) as Lead[]}
        names={names}
        canEdit={canEdit}
        canEditDetails={CAN.editLeads.includes(profile.role)}
        canDelete={profile.role === "super_admin" || profile.role === "branch_manager"}
        showBranch={!branchId}
        nextFollowUp={nextFollowUp}
        canFollowUp={CAN.followUps.includes(profile.role)}
        staff={staff}
        currentUserId={profile.id}
        agentName={profile.full_name}
      />
    </>
  );
}
