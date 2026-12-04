import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { requireProfile, resolveBranchFilter } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { brandFromCode, brandName, branchName, CAN } from "@/lib/constants";
import type { Brand, FollowUp, LeadStage } from "@/lib/types";
import { PageHeader } from "@/components/app/page-header";
import { CardListSkeleton } from "@/components/app/skeletons";
import { BranchFilter } from "@/components/app/branch-filter";
import { BrandFilter } from "@/components/app/brand-filter";
import { cn } from "@/lib/utils";
import { FollowUpList, type FollowUpItem } from "./follow-up-list";

export const metadata: Metadata = { title: "Follow-ups" };

// The title and a skeleton are part of the prefetched shell, so they show the moment a link is
// clicked; the live, per-user (RLS-filtered) data streams in behind Suspense.
export default function FollowUpsPage(props: PageProps<"/dashboard/follow-ups">) {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="Follow-ups" description="Loading…" />
          <CardListSkeleton cards={6} />
        </>
      }
    >
      <FollowUpsContent {...props} />
    </Suspense>
  );
}

async function FollowUpsContent({ searchParams }: PageProps<"/dashboard/follow-ups">) {
  const profile = await requireProfile();
  const sp = await searchParams;
  const isManager = profile.role === "super_admin" || profile.role === "branch_manager";
  const scope = isManager && sp.scope === "team" ? "team" : "mine";
  const branchId = resolveBranchFilter(profile, sp.branch);
  const brand = brandFromCode(sp.brand);
  const supabase = await createClient();

  let q = supabase
    .from("follow_ups")
    // Follow-ups take their company from the lead (inner join only when filtering by company).
    .select(`*, lead:leads${brand ? "!inner" : ""}(id, brand, customer_name, phone, stage, branch_id, assigned_to)`)
    .is("done_at", null)
    .order("due_at")
    .limit(500);
  if (scope === "mine") q = q.eq("assigned_to", profile.id);
  if (branchId) q = q.eq("branch_id", branchId);
  if (brand) q = q.eq("lead.brand", brand);

  const [{ data }, { data: people }] = await Promise.all([q, supabase.from("profiles").select("id, full_name, branch_id, role, is_active")]);
  const names = new Map((people ?? []).map((p) => [p.id, p.full_name as string]));
  const staff = (people ?? [])
    .filter((p) => p.is_active && CAN.followUps.includes(p.role))
    .map((p) => ({ id: p.id, full_name: p.full_name, branch_id: p.branch_id, role: p.role }));

  type Row = FollowUp & {
    lead: { id: string; brand: Brand; customer_name: string; phone: string; stage: LeadStage; branch_id: number; assigned_to: string | null } | null;
  };
  const items: FollowUpItem[] = ((data ?? []) as Row[])
    .filter((r) => r.lead)
    .map((r) => ({
      id: r.id,
      kind: r.kind,
      due_at: r.due_at,
      note: r.note,
      assignee: r.assigned_to ? names.get(r.assigned_to) ?? null : null,
      lead: r.lead!,
    }));

  const branchCode = typeof sp.branch === "string" ? sp.branch : null;
  const href = (s: "mine" | "team") => {
    const p = new URLSearchParams();
    if (s === "team") p.set("scope", "team");
    if (branchCode) p.set("branch", branchCode);
    if (typeof sp.brand === "string" && brand) p.set("brand", sp.brand);
    const qs = p.toString();
    return `/dashboard/follow-ups${qs ? `?${qs}` : ""}`;
  };

  return (
    <>
      <PageHeader
        title="Follow-ups"
        description={`${brand ? `${brandName(brand)} · ` : ""}${scope === "mine" ? "Your calls, WhatsApps and visits" : `Team follow-ups · ${branchId ? branchName(branchId) : "all branches"}`} · finish each one with an outcome and book the next step`}
      >
        {isManager && (
          <div className="inline-flex rounded-lg border p-0.5">
            {(["mine", "team"] as const).map((s) => (
              <Link
                key={s}
                href={href(s)}
                className={cn(
                  "rounded-md px-3 py-1 text-sm transition-colors",
                  scope === s ? "bg-primary font-medium text-primary-foreground" : "text-muted-foreground hover:text-foreground"
                )}
              >
                {s === "mine" ? "Mine" : "Team"}
              </Link>
            ))}
          </div>
        )}
        <BrandFilter />
        {profile.role === "super_admin" && <BranchFilter value={branchCode} />}
      </PageHeader>
      <FollowUpList
        items={items}
        showAssignee={scope === "team"}
        showBranch={profile.role === "super_admin" && !branchId}
        canEdit={CAN.followUps.includes(profile.role)}
        staff={staff}
        currentUserId={profile.id}
        agentName={profile.full_name}
      />
    </>
  );
}
