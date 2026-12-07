"use server";

import { revalidatePath } from "next/cache";
import { ACCOUNT_KINDS, CAN, CONNECTION_TYPES, DISCOS, isBrand, LEAD_STAGES } from "@/lib/constants";
import type { AccountKind, ActionResult, Brand, ConnectionType, Disco, LeadStage } from "@/lib/types";
import { branchFor, dbError, deny, getActor, num, str } from "./_shared";

function revalidate() {
  revalidatePath("/dashboard");
  revalidatePath("/dashboard/leads");
  revalidatePath("/dashboard/leads/[id]", "page");
}

type LeadFields = {
  brand: Brand;
  customer_name: string;
  phone: string;
  email: string | null;
  address: string | null;
  city: string | null;
  disco: Disco;
  utility_ref: string | null;
  connection_type: ConnectionType;
  sanctioned_load_kw: number | null;
  monthly_bill_pkr: number | null;
  source: string | null;
  notes: string | null;
  products_interest: string | null;
};

/** Shared validation for create + edit. */
function readLeadFields(formData: FormData): { fields: LeadFields } | { error: string } {
  const customer_name = str(formData.get("customer_name"));
  const phone = str(formData.get("phone"));
  const disco = str(formData.get("disco")) as Disco | null;
  const connection_type = (str(formData.get("connection_type")) ?? "residential") as ConnectionType;
  const brand = str(formData.get("brand")) ?? "ae_power";
  if (!isBrand(brand)) return { error: "Select a company." };
  if (!customer_name || !phone) return { error: "Customer name and phone are required." };
  if (!disco || !DISCOS.includes(disco)) return { error: "Select a DISCO." };
  if (!CONNECTION_TYPES.some((c) => c.value === connection_type)) return { error: "Invalid connection type." };

  const utility_ref = str(formData.get("utility_ref"))?.replace(/\D/g, "") || null;
  if (utility_ref && utility_ref.length !== 14) return { error: "Utility bill reference must be exactly 14 digits." };

  const monthly_bill_pkr = num(formData.get("monthly_bill_pkr"));
  const sanctioned_load_kw = num(formData.get("sanctioned_load_kw"));
  if ((monthly_bill_pkr ?? 0) < 0 || (sanctioned_load_kw ?? 0) < 0) return { error: "Amounts cannot be negative." };

  return {
    fields: {
      brand,
      customer_name,
      phone,
      email: str(formData.get("email")),
      address: str(formData.get("address")),
      city: str(formData.get("city")),
      disco,
      utility_ref,
      connection_type,
      sanctioned_load_kw,
      monthly_bill_pkr,
      source: str(formData.get("source")),
      notes: str(formData.get("notes")),
      products_interest: str(formData.get("products_interest"))?.slice(0, 500) ?? null,
    },
  };
}

export async function createLead(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, CAN.editLeads);
  if (denied) return denied;

  const branch_id = branchFor(profile!, formData.get("branch_id"));
  if (!branch_id) return { ok: false, error: "Select a branch." };
  const parsed = readLeadFields(formData);
  if ("error" in parsed) return { ok: false, error: parsed.error };
  const { fields } = parsed;

  // Rough opportunity value until a proposal is priced: ~32 months of the current bill.
  const estimated_value_pkr = num(formData.get("estimated_value_pkr")) ?? Math.round((fields.monthly_bill_pkr ?? 0) * 32);

  const { data, error } = await supabase
    .from("leads")
    .insert({ ...fields, branch_id, estimated_value_pkr, assigned_to: profile!.id })
    .select("id")
    .single();

  if (error) return dbError(error);

  // Every new lead starts with a first-contact call within 2 hours, so nobody is forgotten.
  await supabase.from("follow_ups").insert({
    lead_id: data.id,
    kind: "call",
    due_at: new Date(Date.now() + 2 * 3_600_000).toISOString(),
    note: fields.brand === "ae_solar"
      ? "First contact: introduce AE Solar and ask what Huawei equipment they need"
      : "First contact: introduce AE Power and ask about the bill",
    assigned_to: profile!.id,
    branch_id: 0, // set from the lead by a database trigger
  });

  revalidatePath("/dashboard", "layout");
  return { ok: true, id: data.id, message: "Lead created · first call scheduled" };
}

export async function updateLeadStage(id: string, stage: LeadStage, lostReason?: string): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, [...CAN.editLeads, "engineer"]);
  if (denied) return denied;
  if (!LEAD_STAGES.some((s) => s.value === stage)) return { ok: false, error: "Invalid stage" };
  if (stage === "closed_won")
    return { ok: false, error: "A lead is won by accepting its proposal, or by converting it to a dealer account." };
  const reason = lostReason?.trim();
  if (stage === "lost" && !reason) return { ok: false, error: "Give a reason for losing this lead." };

  const { data, error } = await supabase
    .from("leads")
    .update({ stage, lost_reason: stage === "lost" ? reason : null })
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
  const parsed = readLeadFields(formData);
  if ("error" in parsed) return { ok: false, error: parsed.error };

  const estimated_value_pkr = num(formData.get("estimated_value_pkr"));
  if (estimated_value_pkr != null && estimated_value_pkr < 0) return { ok: false, error: "Amounts cannot be negative." };

  const { data, error } = await supabase
    .from("leads")
    .update({ ...parsed.fields, ...(estimated_value_pkr != null ? { estimated_value_pkr } : {}) })
    .eq("id", id)
    .select("id");
  if (error) return dbError(error);
  if (!data?.length) return { ok: false, error: "Lead not found or not editable." };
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

/** Creates a trade account from the lead and marks the lead won (one database transaction). */
export async function convertLeadToAccount(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, CAN.trade);
  if (denied) return denied;
  const lead_id = str(formData.get("lead_id"));
  const kind = (str(formData.get("kind")) ?? "dealer") as AccountKind;
  if (!lead_id) return { ok: false, error: "Missing lead id" };
  if (!ACCOUNT_KINDS.some((k) => k.value === kind)) return { ok: false, error: "Select an account type." };

  const { data, error } = await supabase.rpc("convert_lead_to_account", {
    p_lead_id: lead_id,
    p_kind: kind,
    p_name: str(formData.get("name")),
    p_contact_person: str(formData.get("contact_person")),
  });
  if (error) return dbError(error);
  revalidatePath("/dashboard", "layout");
  return { ok: true, id: data as string, message: "Account created · lead won" };
}
