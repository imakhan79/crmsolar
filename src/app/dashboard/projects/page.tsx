import type { Metadata } from "next";
import { requireProfile, resolveBranchFilter } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { branchName } from "@/lib/constants";
import type { Project } from "@/lib/types";
import { PageHeader } from "@/components/app/page-header";
import { BranchFilter } from "@/components/app/branch-filter";
import { ProjectTracker } from "./project-tracker";

// Live, per-user CRM data (RLS-filtered): loads per request, not prerendered for instant navigation.
export const instant = false;

export const metadata: Metadata = { title: "Installation & Net Metering" };

export default async function ProjectsPage({ searchParams }: PageProps<"/dashboard/projects">) {
  const profile = await requireProfile();
  const sp = await searchParams;
  const branchId = resolveBranchFilter(profile, sp.branch);
  const supabase = await createClient();

  let q = supabase.from("projects").select("*").order("created_at", { ascending: false });
  if (branchId) q = q.eq("branch_id", branchId);
  const [{ data: projects }, { data: staff }] = await Promise.all([
    q,
    supabase.from("profiles").select("id, full_name, role, branch_id").eq("is_active", true),
  ]);

  return (
    <>
      <PageHeader
        title="Installation & Net Metering Tracker"
        description={`${branchId ? branchName(branchId) : "All branches"} · installation milestones and the 5-step DISCO green-meter workflow`}
      >
        {profile.role === "super_admin" && <BranchFilter value={typeof sp.branch === "string" ? sp.branch : null} />}
      </PageHeader>
      <ProjectTracker
        projects={(projects ?? []) as Project[]}
        staff={(staff ?? []).map((s) => ({ id: s.id, name: s.full_name, role: s.role, branch_id: s.branch_id }))}
        canInstall={["super_admin", "branch_manager", "engineer"].includes(profile.role)}
        canNetMeter={["super_admin", "branch_manager", "net_metering_coord"].includes(profile.role)}
        canAssign={["super_admin", "branch_manager"].includes(profile.role)}
        showBranch={!branchId}
      />
    </>
  );
}
