import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { branchFromCode, requireProfile, resolveBranchFilter } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { brandFromCode, brandName, branchName, CAN, LEAD_STAGES } from "@/lib/constants";
import type { Brand, FollowUpKind, Lead } from "@/lib/types";
import { PageHeader } from "@/components/app/page-header";
import { ExportLink } from "@/components/app/export-link";
import { BranchFilter } from "@/components/app/branch-filter";
import { BrandFilter } from "@/components/app/brand-filter";
import { LeadsBoard } from "./leads-board";
import { NewLeadDialog } from "./new-lead-dialog";

export const metadata: Metadata = { title: "Leads & Pipeline" };

type SearchParams = PageProps<"/dashboard/leads">["searchParams"];

// The title and a board skeleton render the moment a link is clicked (they are part of the
// prefetched App Shell); everything that needs the user or live data streams in behind Suspense.
export default function LeadsPage({ searchParams }: PageProps<"/dashboard/leads">) {
  return (
    <>
      <PageHeader
        title="Lead & Sales Pipeline"
        description={
          <>
            <Suspense fallback="Loading…">
              <BranchLabel searchParams={searchParams} />
            </Suspense>{" "}
            · drag cards between stages · proposals win leads
          </>
        }
      >
        <Suspense>
          <HeaderActions searchParams={searchParams} />
        </Suspense>
      </PageHeader>
      <Suspense fallback={<BoardSkeleton />}>
        <LeadsContent searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function BranchLabel({ searchParams }: { searchParams: SearchParams }) {
  const [profile, sp] = await Promise.all([requireProfile(), searchParams]);
  const branchId = resolveBranchFilter(profile, sp.branch);
  const brand = brandFromCode(sp.brand);
  return `${brandName(brand)} · ${branchId ? branchName(branchId) : "all branches"}`;
}

async function HeaderActions({ searchParams }: { searchParams: SearchParams }) {
  const [profile, sp] = await Promise.all([requireProfile(), searchParams]);
  const branchId = resolveBranchFilter(profile, sp.branch);
  return (
    <>
      <BrandFilter />
      {profile.role === "super_admin" && <BranchFilter value={typeof sp.branch === "string" ? sp.branch : null} />}
      <ExportLink kind="leads" searchParams={sp} />
      {CAN.editLeads.includes(profile.role) && (
        <NewLeadDialog
          isSuperAdmin={profile.role === "super_admin"}
          defaultBranchId={branchId ?? profile.branch_id}
          defaultBrand={brandFromCode(sp.brand) ?? undefined}
        />
      )}
    </>
  );
}

async function fetchLeadData(branchId: number | null, brand: Brand | null) {
  const supabase = await createClient();
  let q = supabase.from("leads").select("*").order("stage_changed_at", { ascending: false });
  if (branchId) q = q.eq("branch_id", branchId);
  if (brand) q = q.eq("brand", brand);
  let fq = supabase.from("follow_ups").select("lead_id, branch_id, kind, due_at").is("done_at", null).order("due_at");
  if (branchId) fq = fq.eq("branch_id", branchId);
  const [{ data: leads }, { data: people }, { data: openFollowUps }, { data: converted }] = await Promise.all([
    q,
    supabase.from("profiles").select("id, full_name, branch_id, role, is_active"),
    fq,
    // Leads already converted to a trade account (keyed by lead; RLS limits to visible branches).
    supabase.from("accounts").select("id, lead_id").not("lead_id", "is", null),
  ]);
  return { leads, people, openFollowUps, converted };
}

async function LeadsContent({ searchParams }: { searchParams: SearchParams }) {
  // Per-request before anything reads the clock: the early queries below start ahead of
  // requireProfile() (which would otherwise be the first dynamic access).
  await connection();
  const sp = await searchParams;
  // Start the queries alongside the profile lookup instead of after it. Only a super admin's
  // ?branch= changes the filter; everyone else is pinned to their own branch (RLS enforces it too).
  const requested = branchFromCode(sp.branch);
  const brand = brandFromCode(sp.brand);
  const [profile, early] = await Promise.all([requireProfile(), fetchLeadData(requested, brand)]);
  const branchId = resolveBranchFilter(profile, sp.branch);
  let data = early;
  if (branchId !== requested) {
    data =
      requested === null && branchId !== null
        ? // Unfiltered early read: keep the user's branch, exactly what .eq("branch_id") would return.
          {
            ...early,
            leads: (early.leads ?? []).filter((l) => l.branch_id === branchId),
            openFollowUps: (early.openFollowUps ?? []).filter((f) => f.branch_id === branchId),
          }
        : await fetchLeadData(branchId, brand); // non-admin with a foreign ?branch= in the URL (rare)
  }
  const { leads, people, openFollowUps, converted } = data;
  const accountByLead = Object.fromEntries((converted ?? []).map((a) => [a.lead_id as string, a.id]));

  const names = Object.fromEntries((people ?? []).map((p) => [p.id, p.full_name]));
  // Earliest open follow-up per lead (rows are sorted by due date).
  const nextFollowUp: Record<string, { kind: FollowUpKind; due_at: string }> = {};
  for (const f of openFollowUps ?? []) if (!nextFollowUp[f.lead_id]) nextFollowUp[f.lead_id] = { kind: f.kind, due_at: f.due_at };
  const staff = (people ?? [])
    .filter((p) => p.is_active && CAN.followUps.includes(p.role))
    .map((p) => ({ id: p.id, full_name: p.full_name, branch_id: p.branch_id, role: p.role }));
  const canEdit = CAN.editLeads.includes(profile.role) || profile.role === "engineer";

  return (
    <LeadsBoard
      initialLeads={(leads ?? []) as Lead[]}
      names={names}
      canEdit={canEdit}
      canEditDetails={CAN.editLeads.includes(profile.role)}
      canDelete={profile.role === "super_admin" || profile.role === "branch_manager"}
      showBranch={!branchId}
      showBrand={!brand}
      nextFollowUp={nextFollowUp}
      canFollowUp={CAN.followUps.includes(profile.role)}
      staff={staff}
      currentUserId={profile.id}
      agentName={profile.full_name}
      accountByLead={accountByLead}
      canConvert={CAN.trade.includes(profile.role)}
    />
  );
}

function BoardSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading leads">
      <div className="h-8 w-full max-w-xs animate-pulse rounded-lg bg-muted" />
      <div className="flex gap-3 overflow-hidden pb-4">
        {LEAD_STAGES.map((s, i) => (
          <section key={s.value} className="flex w-72 shrink-0 flex-col gap-2 rounded-xl border border-t-4 bg-muted/40 p-3">
            <div className="text-sm font-semibold text-muted-foreground">{s.label}</div>
            {Array.from({ length: i < 3 ? 2 : 1 }, (_, j) => (
              <div key={j} className="h-20 animate-pulse rounded-lg bg-background/80" />
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}
