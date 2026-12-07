import type { Metadata } from "next";
import { Suspense } from "react";
import { nowMs } from "@/lib/format";
import { requireProfile, resolveBranchFilter } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { brandFromCode, brandName, branchName, CAN } from "@/lib/constants";
import type { Ticket } from "@/lib/types";
import { PageHeader } from "@/components/app/page-header";
import { ExportLink } from "@/components/app/export-link";
import { CardListSkeleton } from "@/components/app/skeletons";
import { BranchFilter } from "@/components/app/branch-filter";
import { BrandFilter } from "@/components/app/brand-filter";
import { SupportDesk } from "./support-desk";
import { NewTicketDialog } from "./new-ticket-dialog";

export const metadata: Metadata = { title: "O&M Support Desk" };

// The title and a skeleton are part of the prefetched shell, so they show the moment a link is
// clicked; the live, per-user (RLS-filtered) data streams in behind Suspense.
export default function SupportPage(props: PageProps<"/dashboard/support">) {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="O&M Support & SLA Desk" description="Loading…" />
          <CardListSkeleton />
        </>
      }
    >
      <SupportContent {...props} />
    </Suspense>
  );
}

async function SupportContent({ searchParams }: PageProps<"/dashboard/support">) {
  const profile = await requireProfile();
  const sp = await searchParams;
  const branchId = resolveBranchFilter(profile, sp.branch);
  const brand = brandFromCode(sp.brand);
  const supabase = await createClient();

  const since = new Date(nowMs() - 30 * 86_400_000).toISOString();
  let tq = supabase
    .from("tickets")
    .select("*, unit:equipment_units(serial_no)")
    .or(`status.in.(open,assigned,in_progress),resolved_at.gte.${since}`)
    .order("sla_due_at", { ascending: true });
  if (branchId) tq = tq.eq("branch_id", branchId);
  if (brand) tq = tq.eq("brand", brand);
  let pq = supabase.from("projects").select("id, project_no, customer_name, branch_id, brand").order("customer_name");
  if (branchId) pq = pq.eq("branch_id", branchId);
  if (brand) pq = pq.eq("brand", brand);

  const [{ data: tickets }, { data: projects }, { data: staff }] = await Promise.all([
    tq,
    pq,
    supabase.from("profiles").select("id, full_name, role, branch_id").eq("is_active", true).in("role", ["engineer", "support_agent", "branch_manager"]),
  ]);

  const technicians = (staff ?? []).map((s) => ({ id: s.id, name: s.full_name, role: s.role, branch_id: s.branch_id }));

  return (
    <>
      <PageHeader
        title="O&M Support & SLA Desk"
        description={`${brandName(brand)} · ${branchId ? branchName(branchId) : "all branches"} · live tickets with SLA countdowns (critical 8h · high 24h · medium 48h · low 72h)`}
      >
        <BrandFilter />
        {profile.role === "super_admin" && <BranchFilter value={typeof sp.branch === "string" ? sp.branch : null} />}
        <ExportLink kind="tickets" searchParams={sp} />
        {CAN.createTickets.includes(profile.role) && (
          <NewTicketDialog
            projects={(projects ?? []).map((p) => ({ id: p.id, label: `${p.customer_name} · ${p.project_no}${brand ? "" : ` · ${brandName(p.brand)}`}`, branch_id: p.branch_id }))}
            technicians={technicians}
            isSuperAdmin={profile.role === "super_admin"}
            defaultBranchId={branchId ?? profile.branch_id}
            defaultBrand={brand ?? undefined}
          />
        )}
      </PageHeader>
      <SupportDesk
        tickets={(tickets ?? []).map((t) => ({ ...t, serial_no: (t.unit as { serial_no: string } | null)?.serial_no ?? null })) as (Ticket & { serial_no: string | null })[]}
        technicians={technicians}
        canEdit={CAN.editTickets.includes(profile.role)}
        showBranch={!branchId}
        showBrand={!brand}
        currentUserId={profile.id}
      />
    </>
  );
}
