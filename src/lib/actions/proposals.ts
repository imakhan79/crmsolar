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
  /** Revising an issued quotation: the new one is numbered -R1, -R2… and replaces it. */
  reviseOf?: string | null;
};

export async function createProposal(input: ProposalInput): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, CAN.editProposals);
  if (denied) return denied;

  const { data: lead } = await supabase.from("leads").select("id, branch_id, stage").eq("id", input.leadId).single();
  if (!lead) return { ok: false, error: "Lead not found." };

  if (input.reviseOf) {
    const { data: parent } = await supabase
      .from("proposals")
      .select("lead_id, status, superseded_at")
      .eq("id", input.reviseOf)
      .maybeSingle();
    if (!parent || parent.lead_id !== lead.id) return { ok: false, error: "The quotation being revised was not found for this lead." };
    if (parent.status === "accepted") return { ok: false, error: "An accepted quotation cannot be revised." };
    if (parent.superseded_at) return { ok: false, error: "This quotation has already been revised; revise the latest one." };
  }

  const ids = [input.panelId, input.inverterId, input.batteryId].filter(Boolean) as string[];
  const { data: items } = await supabase.from("equipment_catalog").select("*").in("id", ids);
  const byId = new Map((items as Equipment[] | null)?.map((e) => [e.id, e]) ?? []);
  const panel = byId.get(input.panelId);
  const inverter = byId.get(input.inverterId);
  const battery = input.batteryId ? byId.get(input.batteryId) : undefined;
  if (panel?.type !== "panel" || inverter?.type !== "inverter") return { ok: false, error: "Select a valid panel and inverter." };
  if (input.batteryId && battery?.type !== "battery") return { ok: false, error: "Invalid battery." };
  const finite = (n: unknown) => typeof n === "number" && Number.isFinite(n);
  if (!finite(input.monthlyBillPkr) || input.monthlyBillPkr <= 0) return { ok: false, error: "Enter the customer's monthly bill." };
  if (!finite(input.tariffPkrPerKwh) || input.tariffPkrPerKwh <= 0 || input.tariffPkrPerKwh > 200)
    return { ok: false, error: "Tariff must be between 0 and 200 PKR/kWh." };
  if (!finite(input.discountPkr) || input.discountPkr < 0) return { ok: false, error: "Discount cannot be negative." };
  const batteryQty = battery && finite(input.batteryQty) ? Math.max(0, Math.floor(input.batteryQty)) : 0;
  const inverterQty = finite(input.inverterQty) && input.inverterQty! > 0 ? Math.floor(input.inverterQty!) : undefined;

  // Server is the source of truth for all pricing.
  const r = calculateSizing({
    monthlyBillPkr: input.monthlyBillPkr,
    tariffPkrPerKwh: input.tariffPkrPerKwh,
    targetKw: input.targetKw,
    panel,
    inverter,
    inverterQty,
    battery: battery ?? null,
    batteryQty,
    includeNetMetering: input.includeNetMetering,
    discountPkr: input.discountPkr,
  });
  if (r.systemKw <= 0 || r.total <= 0) return { ok: false, error: "Enter a monthly bill to size the system." };
  // Branch managers and super admins are the approval for deeper discounts (enforced in the DB too).
  if (input.discountPkr > r.subtotal * 0.25 && !["super_admin", "branch_manager"].includes(profile!.role))
    return { ok: false, error: "Discount above 25% needs a branch manager or super admin." };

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
      battery_qty: batteryQty,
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
      revision_of: input.reviseOf || null,
    })
    .select("id, total_pkr, proposal_no")
    .single();
  if (error) return dbError(error);

  const leadUpdate: Record<string, unknown> = { estimated_value_pkr: Number(data.total_pkr), monthly_bill_pkr: input.monthlyBillPkr };
  if (["new_inquiry", "site_survey_scheduled", "survey_completed"].includes(lead.stage)) leadUpdate.stage = "proposal_sent";
  await supabase.from("leads").update(leadUpdate).eq("id", lead.id);

  revalidatePath("/dashboard/proposals");
  if (input.reviseOf) revalidatePath(`/dashboard/proposals/${input.reviseOf}`);
  revalidatePath("/dashboard/leads");
  revalidatePath("/dashboard/leads/[id]", "page");
  revalidatePath("/dashboard");
  return { ok: true, id: data.id, message: input.reviseOf ? `Revision ${data.proposal_no} issued` : "Proposal created" };
}

const STATUSES: ProposalStatus[] = ["draft", "sent", "accepted", "rejected"];

/** Accepting a proposal wins the lead and opens an installation project (done atomically by a DB trigger). */
export async function updateProposalStatus(id: string, status: ProposalStatus): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, CAN.editProposals);
  if (denied) return denied;
  if (!STATUSES.includes(status)) return { ok: false, error: "Invalid status" };

  const { data, error } = await supabase.from("proposals").update({ status }).eq("id", id).select("id");
  if (error) return dbError(error);
  if (!data?.length) return { ok: false, error: "Proposal not found or not editable." };

  revalidatePath("/dashboard/projects");
  revalidatePath("/dashboard/proposals");
  revalidatePath(`/dashboard/proposals/${id}`);
  revalidatePath("/dashboard/leads");
  revalidatePath("/dashboard/leads/[id]", "page");
  revalidatePath("/dashboard");
  return { ok: true, message: status === "accepted" ? "Proposal accepted — project created" : `Proposal marked ${status}` };
}
