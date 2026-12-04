import type { Metadata } from "next";
import { Suspense } from "react";
import { requireProfile, resolveBranchFilter } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { brandFromCode, brandName, branchName, CAN } from "@/lib/constants";
import type { SiteSurvey } from "@/lib/types";
import { PageHeader } from "@/components/app/page-header";
import { CardListSkeleton } from "@/components/app/skeletons";
import { BranchFilter } from "@/components/app/branch-filter";
import { BrandFilter } from "@/components/app/brand-filter";
import { ScheduleSurveyDialog } from "./schedule-survey-dialog";
import { SurveyList, type SurveyRow } from "./survey-list";

export const metadata: Metadata = { title: "Site Surveys" };

// The title and a skeleton are part of the prefetched shell, so they show the moment a link is
// clicked; the live, per-user (RLS-filtered) data streams in behind Suspense.
export default function SurveysPage(props: PageProps<"/dashboard/surveys">) {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="Site Survey & Engineering" description="Loading…" />
          <CardListSkeleton />
        </>
      }
    >
      <SurveysContent {...props} />
    </Suspense>
  );
}

async function SurveysContent({ searchParams }: PageProps<"/dashboard/surveys">) {
  const profile = await requireProfile();
  const sp = await searchParams;
  const branchId = resolveBranchFilter(profile, sp.branch);
  const brand = brandFromCode(sp.brand);
  const supabase = await createClient();

  let sq = supabase
    .from("site_surveys")
    // Surveys take their company from the lead (inner join only when filtering by company).
    .select(`*, lead:leads${brand ? "!inner" : ""}(customer_name, phone, address, disco, utility_ref, monthly_bill_pkr)`)
    .order("scheduled_at", { ascending: false });
  if (branchId) sq = sq.eq("branch_id", branchId);
  if (brand) sq = sq.eq("lead.brand", brand);

  let lq = supabase
    .from("leads")
    .select("id, customer_name, branch_id, stage")
    .in("stage", ["new_inquiry", "site_survey_scheduled", "survey_completed", "proposal_sent", "negotiation"])
    .order("customer_name");
  if (branchId) lq = lq.eq("branch_id", branchId);
  if (brand) lq = lq.eq("brand", brand);

  const [{ data: surveys }, { data: leads }, { data: staff }] = await Promise.all([
    sq,
    lq,
    supabase.from("profiles").select("id, full_name, role, branch_id").eq("is_active", true),
  ]);

  // Signed URLs for private roof photos & SLDs (1 hour)
  const allPaths = (surveys ?? []).flatMap((s) => [...(s.roof_photo_paths ?? []), ...(s.sld_path ? [s.sld_path] : [])]);
  const signed: Record<string, string> = {};
  if (allPaths.length) {
    const { data } = await supabase.storage.from("site-surveys").createSignedUrls(allPaths, 3600);
    for (const d of data ?? []) if (d.signedUrl && d.path) signed[d.path] = d.signedUrl;
  }

  const names = Object.fromEntries((staff ?? []).map((p) => [p.id, p.full_name]));
  const engineers = (staff ?? []).filter((p) => ["engineer", "branch_manager"].includes(p.role));

  const rows: SurveyRow[] = (surveys ?? []).map((s) => ({
    ...(s as SiteSurvey),
    lead: s.lead as SurveyRow["lead"],
    surveyorName: s.surveyor_id ? names[s.surveyor_id] ?? null : null,
    signedOffByName: s.signed_off_by ? names[s.signed_off_by] ?? null : null,
    photoUrls: (s.roof_photo_paths ?? []).map((p: string) => ({ path: p, url: signed[p] ?? null })),
    sldUrl: s.sld_path ? signed[s.sld_path] ?? null : null,
  }));

  return (
    <>
      <PageHeader
        title="Site Survey & Engineering"
        description={`${brandName(brand)} · ${branchId ? branchName(branchId) : "all branches"} · roof assessment, cable runs, earthing and engineering sign-off`}
      >
        <BrandFilter />
        {profile.role === "super_admin" && <BranchFilter value={typeof sp.branch === "string" ? sp.branch : null} />}
        {CAN.editSurveys.includes(profile.role) && (
          <ScheduleSurveyDialog
            leads={(leads ?? []).map((l) => ({ id: l.id, label: `${l.customer_name}${branchId ? "" : ` · ${branchName(l.branch_id)}`}`, branch_id: l.branch_id }))}
            engineers={engineers.map((e) => ({ id: e.id, name: e.full_name, branch_id: e.branch_id }))}
          />
        )}
      </PageHeader>
      <SurveyList
        rows={rows}
        canEdit={CAN.editSurveys.includes(profile.role)}
        canSignOff={CAN.signOffSurvey.includes(profile.role)}
        showBranch={!branchId}
      />
    </>
  );
}
