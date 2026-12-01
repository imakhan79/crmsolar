"use server";

import { revalidatePath } from "next/cache";
import { CAN, DISCOS, LEAD_STAGES } from "@/lib/constants";
import type { ActionResult, ConnectionType, Disco, LeadStage } from "@/lib/types";
import { branchFor, dbError, deny, getActor, num, str } from "./_shared";

function revalidate() {
  revalidatePath("/dashboard");
  revalidatePath("/dashboard/leads");
}

export async function createLead(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, CAN.editLeads);
  if (denied) return denied;

  const branch_id = branchFor(profile!, formData.get("branch_id"));
  if (!branch_id) return { ok: false, error: "Select a branch." };

  const customer_name = str(formData.get("customer_name"));
  const phone = str(formData.get("phone"));
  const disco = str(formData.get("disco")) as Disco | null;
  if (!customer_name || !phone) return { ok: false, error: "Customer name and phone are required." };
  if (!disco || !DISCOS.includes(disco)) return { ok: false, error: "Select a DISCO." };

  const utility_ref = str(formData.get("utility_ref"))?.replace(/\D/g, "") ?? null;
  if (utility_ref && utility_ref.length !== 14)
    return { ok: false, error: "Utility bill reference must be exactly 14 digits." };

  const monthly_bill_pkr = num(formData.get("monthly_bill_pkr"));
  // Rough opportunity value: ~PKR 33/month-bill-rupee ≈ system cost recovered in ~3 years
  const estimated_value_pkr = num(formData.get("estimated_value_pkr")) ?? Math.round((monthly_bill_pkr ?? 0) * 32);

  const { data, error } = await supabase
    .from("leads")
    .insert({
      branch_id,
      customer_name,
      phone,
      email: str(formData.get("email")),
      address: str(formData.get("address")),
      city: str(formData.get("city")),
      disco,
      utility_ref,
      connection_type: (str(formData.get("connection_type")) ?? "residential") as ConnectionType,
      sanctioned_load_kw: num(formData.get("sanctioned_load_kw")),
      monthly_bill_pkr,
      estimated_value_pkr,
      source: str(formData.get("source")),
      notes: str(formData.get("notes")),
      assigned_to: profile!.id,
    })
    .select("id")
    .single();

  if (error) return dbError(error);
  revalidate();
  return { ok: true, id: data.id, message: "Lead created" };
}

export async function updateLeadStage(id: string, stage: LeadStage, lostReason?: string): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, [...CAN.editLeads, "engineer"]);
  if (denied) return denied;
  if (!LEAD_STAGES.some((s) => s.value === stage)) return { ok: false, error: "Invalid stage" };

  const { data, error } = await supabase
    .from("leads")
    .update({ stage, lost_reason: stage === "lost" ? (lostReason ?? null) : null })
    .eq("id", id)
    .select("id");
  if (error) return dbError(error);
  if (!data?.length) return { ok: false, error: "Lead not found or not editable." };
  revalidate();
  return { ok: true };
}

export async function updateLead(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, CAN.editLeads);
  if (denied) return denied;

  const id = str(formData.get("id"));
  if (!id) return { ok: false, error: "Missing lead id" };
  const utility_ref = str(formData.get("utility_ref"))?.replace(/\D/g, "") ?? null;
  if (utility_ref && utility_ref.length !== 14)
    return { ok: false, error: "Utility bill reference must be exactly 14 digits." };

  const { error } = await supabase
    .from("leads")
    .update({
      customer_name: str(formData.get("customer_name")) ?? undefined,
      phone: str(formData.get("phone")) ?? undefined,
      email: str(formData.get("email")),
      address: str(formData.get("address")),
      disco: (str(formData.get("disco")) as Disco) ?? undefined,
      utility_ref,
      monthly_bill_pkr: num(formData.get("monthly_bill_pkr")),
      estimated_value_pkr: num(formData.get("estimated_value_pkr")) ?? undefined,
      notes: str(formData.get("notes")),
    })
    .eq("id", id);
  if (error) return dbError(error);
  revalidate();
  return { ok: true, message: "Lead updated" };
}

export async function deleteLead(id: string): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, ["super_admin", "branch_manager"]);
  if (denied) return denied;
  const { data, error } = await supabase.from("leads").delete().eq("id", id).select("id");
  if (error) return dbError(error);
  if (!data?.length) return { ok: false, error: "Lead not found or not deletable." };
  revalidate();
  return { ok: true, message: "Lead deleted" };
}
