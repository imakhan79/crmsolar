import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { brandName, branchName, CAN } from "@/lib/constants";
import type { Equipment, Proposal } from "@/lib/types";
import { PageHeader } from "@/components/app/page-header";
import { CardListSkeleton } from "@/components/app/skeletons";
import { Card } from "@/components/ui/card";
import { ProposalBuilder, type RevisionStart } from "./proposal-builder";

export const metadata: Metadata = { title: "New proposal" };

// The title and a skeleton are part of the prefetched shell, so they show the moment a link is
// clicked; the live, per-user (RLS-filtered) data streams in behind Suspense.
export default function NewProposalPage(props: PageProps<"/dashboard/proposals/new">) {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="Smart Solar Sizing & BOQ" description="Size from the monthly bill, choose Tier-1 equipment, and issue a quotation under the lead's company." />
          <CardListSkeleton cards={2} />
        </>
      }
    >
      <NewProposalContent {...props} />
    </Suspense>
  );
}

async function NewProposalContent({ searchParams }: PageProps<"/dashboard/proposals/new">) {
  const profile = await requireProfile();
  if (!CAN.editProposals.includes(profile.role)) redirect("/dashboard/proposals");
  const sp = await searchParams;
  const supabase = await createClient();
  const reviseId = typeof sp.revise === "string" && /^[0-9a-f-]{36}$/.test(sp.revise) ? sp.revise : null;
  if (reviseId) return <Revise id={reviseId} />;

  const [{ data: leads }, { data: catalog }] = await Promise.all([
    supabase
      .from("leads")
      .select("id, brand, customer_name, monthly_bill_pkr, branch_id, disco")
      .not("stage", "in", "(closed_won,lost)")
      .order("customer_name"),
    // Unpriced items (e.g. newly added Huawei models at PKR 0) stay out until priced.
    supabase.from("equipment_catalog").select("*").eq("is_active", true).gt("unit_price_pkr", 0).order("brand"),
  ]);

  return (
    <>
      <PageHeader
        title="Smart Solar Sizing & BOQ"
        description="Size from the monthly bill, choose Tier-1 equipment, and issue a quotation under the lead's company."
      />
      <ProposalBuilder
        leads={(leads ?? []).map((l) => ({
          id: l.id,
          label: `${l.customer_name} · ${brandName(l.brand)} · ${l.disco}${profile.role === "super_admin" ? ` · ${branchName(l.branch_id)}` : ""}`,
          monthlyBill: Number(l.monthly_bill_pkr ?? 0),
        }))}
        catalog={(catalog ?? []) as Equipment[]}
        initialLeadId={typeof sp.lead === "string" ? sp.lead : undefined}
      />
    </>
  );
}

/** Revising an issued quotation: same lead, starting from the original's choices. */
async function Revise({ id }: { id: string }) {
  const supabase = await createClient();
  const { data } = await supabase.from("proposals").select("*, lead:leads(id, brand, customer_name, monthly_bill_pkr, disco, stage)").eq("id", id).maybeSingle();
  const p = data as (Proposal & { lead: { id: string; brand: Proposal["brand"]; customer_name: string; monthly_bill_pkr: number | null; disco: string; stage: string } | null }) | null;
  const blocked = !p || !p.lead
    ? "That quotation was not found."
    : p.status === "accepted"
      ? "This quotation was accepted and opened a project, so it cannot be revised."
      : p.superseded_at
        ? "This quotation has already been revised. Revise the latest version instead."
        : ["closed_won", "lost"].includes(p.lead.stage)
          ? "This lead is closed. Reopen it before revising the quotation."
          : null;
  const title = p ? `Revise ${p.proposal_no}` : "Revise quotation";
  if (blocked || !p || !p.lead) {
    return (
      <>
        <PageHeader title={title} />
        <Card className="p-8 text-center text-sm text-muted-foreground">
          {blocked}{" "}
          {p && <Link href={`/dashboard/proposals/${p.id}`} className="font-medium text-primary hover:underline">Back to the quotation</Link>}
        </Card>
      </>
    );
  }

  const { data: catalog } = await supabase.from("equipment_catalog").select("*").eq("is_active", true).gt("unit_price_pkr", 0).order("brand");
  const revision: RevisionStart = {
    id: p.id,
    proposalNo: p.proposal_no,
    // The bill the original was sized from (units × tariff).
    monthlyBill: Math.round(Number(p.monthly_units_kwh) * Number(p.tariff_pkr_per_kwh)),
    tariff: Number(p.tariff_pkr_per_kwh),
    targetKw: Number(p.system_kw),
    panelId: p.panel_id ?? "",
    inverterId: p.inverter_id,
    batteryId: p.battery_id,
    batteryQty: p.battery_qty,
    netMetering: Number(p.net_metering_cost_pkr) > 0,
    discount: Number(p.discount_pkr),
    notes: p.notes ?? "",
  };
  return (
    <>
      <PageHeader
        title={title}
        description={`${p.lead.customer_name} · ${brandName(p.lead.brand)} · change anything and issue it as a new revision; the original is kept and marked superseded`}
      />
      <ProposalBuilder
        leads={[{ id: p.lead.id, label: `${p.lead.customer_name} · ${brandName(p.lead.brand)} · ${p.lead.disco}`, monthlyBill: revision.monthlyBill }]}
        catalog={(catalog ?? []) as Equipment[]}
        initialLeadId={p.lead.id}
        revision={revision}
      />
    </>
  );
}
