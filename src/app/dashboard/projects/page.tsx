import type { Metadata } from "next";
import { Suspense } from "react";
import { requireProfile, resolveBranchFilter } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { brandFromCode, brandName, branchName } from "@/lib/constants";
import type { Project } from "@/lib/types";
import { PageHeader } from "@/components/app/page-header";
import { CardListSkeleton } from "@/components/app/skeletons";
import { BranchFilter } from "@/components/app/branch-filter";
import { BrandFilter } from "@/components/app/brand-filter";
import { ProjectTracker } from "./project-tracker";

export const metadata: Metadata = { title: "Installation & Net Metering" };

// The title and a skeleton are part of the prefetched shell, so they show the moment a link is
// clicked; the live, per-user (RLS-filtered) data streams in behind Suspense.
export default function ProjectsPage(props: PageProps<"/dashboard/projects">) {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="Installation & Net Metering Tracker" description="Loading…" />
          <CardListSkeleton />
        </>
      }
    >
      <ProjectsContent {...props} />
    </Suspense>
  );
}

async function ProjectsContent({ searchParams }: PageProps<"/dashboard/projects">) {
  const profile = await requireProfile();
  const sp = await searchParams;
  const branchId = resolveBranchFilter(profile, sp.branch);
  const brand = brandFromCode(sp.brand);
  const supabase = await createClient();

  let q = supabase.from("projects").select("*").order("created_at", { ascending: false });
  if (branchId) q = q.eq("branch_id", branchId);
  if (brand) q = q.eq("brand", brand);
  const [{ data: projects }, { data: staff }] = await Promise.all([
    q,
    supabase.from("profiles").select("id, full_name, role, branch_id").eq("is_active", true),
  ]);

  return (
    <>
      <PageHeader
        title="Installation & Net Metering Tracker"
        description={`${brandName(brand)} · ${branchId ? branchName(branchId) : "all branches"} · installation milestones and the 5-step DISCO green-meter workflow`}
      >
        <BrandFilter />
        {profile.role === "super_admin" && <BranchFilter value={typeof sp.branch === "string" ? sp.branch : null} />}
      </PageHeader>
      <ProjectTracker
        projects={(projects ?? []) as Project[]}
        staff={(staff ?? []).map((s) => ({ id: s.id, name: s.full_name, role: s.role, branch_id: s.branch_id }))}
        canInstall={["super_admin", "branch_manager", "engineer"].includes(profile.role)}
        canNetMeter={["super_admin", "branch_manager", "net_metering_coord"].includes(profile.role)}
        canAssign={["super_admin", "branch_manager"].includes(profile.role)}
        showBranch={!branchId}
        showBrand={!brand}
      />
    </>
  );
}
