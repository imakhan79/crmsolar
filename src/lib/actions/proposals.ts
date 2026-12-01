"use server";

import { revalidatePath } from "next/cache";
import { CAN } from "@/lib/constants";
import { calculateSizing } from "@/lib/solar";
import type { ActionResult, Equipment, ProposalStatus } from "@/lib/types";
import { dbError, deny, getActor } from "./_shared";

export type ProposalInput = {
  leadId: string;
  monthlyBillPkr: number;
  tariffPkrPerKwh: number;
  targetKw?: number | null;
  panelId: string;
  inverterId: string;
  inverterQty?: number;
  batteryId?: string | null;
  batteryQty: number;
  includeNetMetering: boolean;
  discountPkr: number;
  notes?: string;
};

export async function createProposal(input: ProposalInput): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, CAN.editProposals);
  if (denied) return denied;

  const { data: lead } = await supabase.from("leads").select("id, branch_id, stage").eq("id", input.leadId).single();
  if (!lead) return { ok: false, error: "Lead not found." };

  const ids = [input.panelId, input.inverterId, input.batteryId].filter(Boolean) as string[];
  const { data: items } = await supabase.from("equipment_catalog").select("*").in("id", ids);
  const byId = new Map((items as Equipment[] | null)?.map((e) => [e.id, e]) ?? []);
  const panel = byId.get(input.panelId);
  const inverter = byId.get(input.inverterId);
  const battery = input.batteryId ? byId.get(input.batteryId) : undefined;
  if (panel?.type !== "panel" || inverter?.type !== "inverter") return { ok: false, error: "Select a valid panel and inverter." };
  if (input.batteryId && battery?.type !== "battery") return { ok: false, error: "Invalid battery." };
  if (input.discountPkr < 0) return { ok: false, error: "Discount cannot be negative." };

  // Server is the source of truth for all pricing.
  const r = calculateSizing({
    monthlyBillPkr: input.monthlyBillPkr,
    tariffPkrPerKwh: input.tariffPkrPerKwh,
    targetKw: input.targetKw,
    panel,
    inverter,
    inverterQty: input.inverterQty,
    battery: battery ?? null,
    batteryQty: battery ? Math.max(0, Math.floor(input.batteryQty)) : 0,
    includeNetMetering: input.includeNetMetering,
    discountPkr: input.discountPkr,
  });
  if (r.systemKw <= 0 || r.total <= 0) return { ok: false, error: "Enter a monthly bill to size the system." };
  if (input.discountPkr > r.subtotal * 0.25) return { ok: false, error: "Discount above 25% needs management approval." };

  const { data, error } = await supabase
    .from("proposals")
    .insert({
      lead_id: lead.id,
      branch_id: lead.branch_id,
      status: "sent",
      tariff_pkr_per_kwh: input.tariffPkrPerKwh,
      monthly_units_kwh: r.monthlyUnitsKwh,
      system_kw: r.systemKw,
      panel_id: panel.id,
      panel_qty: r.panelQty,
      inverter_id: inverter.id,
      inverter_qty: r.inverterQty,
      battery_id: battery?.id ?? null,
      battery_qty: battery ? input.batteryQty : 0,
      structure_cost_pkr: r.structureCost,
      bos_cost_pkr: r.bosCost,
      installation_cost_pkr: r.installationCost,
      net_metering_cost_pkr: r.netMeteringCost,
      discount_pkr: input.discountPkr,
      subtotal_pkr: r.subtotal,
      total_pkr: r.total,
      annual_generation_kwh: r.annualGenerationKwh,
      annual_savings_pkr: r.annualSavingsPkr,
      payback_years: r.paybackYears,
      roi_25y_pct: r.roi25yPct,
      notes: input.notes?.trim() || null,
    })
    .select("id")
    .single();
  if (error) return dbError(error);

  const leadUpdate: Record<string, unknown> = { estimated_value_pkr: r.total, monthly_bill_pkr: input.monthlyBillPkr };
  if (["new_inquiry", "site_survey_scheduled", "survey_completed"].includes(lead.stage)) leadUpdate.stage = "proposal_sent";
  await supabase.from("leads").update(leadUpdate).eq("id", lead.id);

  revalidatePath("/dashboard/proposals");
  revalidatePath("/dashboard/leads");
  revalidatePath("/dashboard");
  return { ok: true, id: data.id, message: "Proposal created" };
}

/** Accepting a proposal wins the lead and opens an installation project. */
export async function updateProposalStatus(id: string, status: ProposalStatus): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, CAN.editProposals);
  if (denied) return denied;

  const { data: p, error } = await supabase
    .from("proposals")
    .update({ status })
    .eq("id", id)
    .select("id, lead_id, branch_id, system_kw")
    .single();
  if (error) return dbError(error);

  if (status === "accepted") {
    const { data: lead } = await supabase
      .from("leads")
      .select("id, customer_name, phone, address, disco, utility_ref")
      .eq("id", p.lead_id)
      .single();
    await supabase.from("leads").update({ stage: "closed_won" }).eq("id", p.lead_id);

    const { data: existing } = await supabase.from("projects").select("id").eq("proposal_id", p.id).maybeSingle();
    if (lead && !existing) {
      const { error: projErr } = await supabase.from("projects").insert({
        lead_id: lead.id,
        proposal_id: p.id,
        branch_id: p.branch_id,
        customer_name: lead.customer_name,
        phone: lead.phone,
        site_address: lead.address,
        disco: lead.disco,
        utility_ref: lead.utility_ref,
        system_kw: p.system_kw,
      });
      if (projErr) {
        const e = dbError(projErr);
        return { ok: false, error: `Proposal accepted, but project creation failed: ${e.ok ? "" : e.error}` };
      }
    }
    revalidatePath("/dashboard/projects");
  } else if (status === "rejected") {
    await supabase.from("leads").update({ stage: "negotiation" }).eq("id", p.lead_id).eq("stage", "proposal_sent");
  }

  revalidatePath("/dashboard/proposals");
  revalidatePath(`/dashboard/proposals/${id}`);
  revalidatePath("/dashboard/leads");
  revalidatePath("/dashboard");
  return { ok: true, message: status === "accepted" ? "Proposal accepted — project created" : `Proposal marked ${status}` };
}
