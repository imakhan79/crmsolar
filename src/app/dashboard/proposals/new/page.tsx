import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { branchName, CAN } from "@/lib/constants";
import type { Equipment } from "@/lib/types";
import { PageHeader } from "@/components/app/page-header";
import { ProposalBuilder } from "./proposal-builder";

// Live, per-user CRM data (RLS-filtered): loads per request, not prerendered for instant navigation.
export const instant = false;

export const metadata: Metadata = { title: "New proposal" };

export default async function NewProposalPage({ searchParams }: PageProps<"/dashboard/proposals/new">) {
  const profile = await requireProfile();
  if (!CAN.editProposals.includes(profile.role)) redirect("/dashboard/proposals");
  const sp = await searchParams;
  const supabase = await createClient();

  const [{ data: leads }, { data: catalog }] = await Promise.all([
    supabase
      .from("leads")
      .select("id, customer_name, monthly_bill_pkr, branch_id, disco")
      .not("stage", "in", "(closed_won,lost)")
      .order("customer_name"),
    supabase.from("equipment_catalog").select("*").eq("is_active", true).order("brand"),
  ]);

  return (
    <>
      <PageHeader
        title="Smart Solar Sizing & BOQ"
        description="Size from the monthly bill, choose Tier-1 equipment, and issue an AE Power quotation."
      />
      <ProposalBuilder
        leads={(leads ?? []).map((l) => ({
          id: l.id,
          label: `${l.customer_name} · ${l.disco}${profile.role === "super_admin" ? ` · ${branchName(l.branch_id)}` : ""}`,
          monthlyBill: Number(l.monthly_bill_pkr ?? 0),
        }))}
        catalog={(catalog ?? []) as Equipment[]}
        initialLeadId={typeof sp.lead === "string" ? sp.lead : undefined}
      />
    </>
  );
}
