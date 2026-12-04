import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { brandName, branchName, CAN } from "@/lib/constants";
import type { Equipment } from "@/lib/types";
import { PageHeader } from "@/components/app/page-header";
import { CardListSkeleton } from "@/components/app/skeletons";
import { ProposalBuilder } from "./proposal-builder";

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
