"use server";

import { revalidatePath } from "next/cache";
import { CAN } from "@/lib/constants";
import type { ActionResult } from "@/lib/types";
import { branchFor, dbError, deny, getActor, isoDate, num, str } from "./_shared";

function revalidate(contractId?: string, projectId?: string | null) {
  revalidatePath("/dashboard/amc");
  if (contractId) revalidatePath(`/dashboard/amc/${contractId}`);
  if (projectId) revalidatePath(`/dashboard/projects/${projectId}`);
  revalidatePath("/dashboard");
}

const UUID = /^[0-9a-f-]{36}$/;

/** Last day of a term that starts on `start` and runs `months` months. */
function termEnd(start: string, months: number) {
  const d = new Date(`${start}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + months);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/**
 * New contract (or a renewal, when renewed_from is set). Visits are scheduled by the
 * database across the term. A linked project supplies the customer, branch and company.
 */
export async function createAmc(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, CAN.amc);
  if (denied) return denied;
  const project_id = str(formData.get("project_id"));
  if (project_id && !UUID.test(project_id)) return { ok: false, error: "Unknown project." };
  const renewed_from = str(formData.get("renewed_from"));
  const start_date = isoDate(formData.get("start_date"));
  const months = num(formData.get("term_months"));
  const visits_per_year = num(formData.get("visits_per_year"));
  const fee_pkr = num(formData.get("fee_pkr")) ?? 0;
  if (!start_date) return { ok: false, error: "Enter the start date." };
  if (months == null || !Number.isInteger(months) || months < 1 || months > 60) return { ok: false, error: "Term must be 1 to 60 months." };
  if (visits_per_year == null || !Number.isInteger(visits_per_year) || visits_per_year < 1 || visits_per_year > 24)
    return { ok: false, error: "Visits per year must be 1 to 24." };
  if (fee_pkr < 0) return { ok: false, error: "The fee cannot be negative." };

  let branch_id: number | null;
  let customer_name = str(formData.get("customer_name"));
  if (project_id) {
    const { data: pj } = await supabase.from("projects").select("branch_id").eq("id", project_id).maybeSingle();
    if (!pj) return { ok: false, error: "Project not found." };
    branch_id = pj.branch_id;
    customer_name ??= ""; // filled from the project by the database
  } else {
    branch_id = branchFor(profile!, formData.get("branch_id"));
    if (!branch_id) return { ok: false, error: "Select a branch." };
    if (!customer_name) return { ok: false, error: "Enter the customer's name." };
  }
  const kw = num(formData.get("system_kw"));
  if (kw != null && kw <= 0) return { ok: false, error: "System size must be above zero." };

  const { data, error } = await supabase
    .from("amc_contracts")
    .insert({
      project_id,
      branch_id,
      ...(project_id ? {} : { brand: str(formData.get("brand")) === "ae_solar" ? "ae_solar" : "ae_power" }),
      customer_name,
      phone: str(formData.get("phone")),
      site_address: str(formData.get("site_address")),
      system_kw: kw,
      start_date,
      end_date: termEnd(start_date, months),
      visits_per_year,
      fee_pkr,
      scope: str(formData.get("scope")),
      renewed_from: renewed_from && UUID.test(renewed_from) ? renewed_from : null,
      contract_no: "", // numbered by the database
    })
    .select("id, contract_no")
    .single();
  if (error) {
    if (error.code === "23505" && renewed_from) return { ok: false, error: "This contract has already been renewed." };
    return dbError(error);
  }
  revalidate(data.id, project_id);
  if (renewed_from) revalidatePath(`/dashboard/amc/${renewed_from}`);
  return { ok: true, id: data.id, message: `${data.contract_no} created · visits scheduled` };
}

/** Contact details, fee and scope; the term and visit count are fixed once visits are scheduled. */
export async function updateAmc(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, CAN.amc);
  if (denied) return denied;
  const id = str(formData.get("id"));
  if (!id) return { ok: false, error: "Missing contract id" };
  const customer_name = str(formData.get("customer_name"));
  if (!customer_name) return { ok: false, error: "Enter the customer's name." };
  const fee_pkr = num(formData.get("fee_pkr")) ?? 0;
  if (fee_pkr < 0) return { ok: false, error: "The fee cannot be negative." };
  const received = str(formData.get("fee_received_on"));
  const fee_received_on = received ? isoDate(received) : null;
  if (received && !fee_received_on) return { ok: false, error: "Enter a valid date for the fee." };
  const { data, error } = await supabase
    .from("amc_contracts")
    .update({
      customer_name,
      phone: str(formData.get("phone")),
      site_address: str(formData.get("site_address")),
      fee_pkr,
      fee_received_on,
      fee_reference: str(formData.get("fee_reference")),
      scope: str(formData.get("scope")),
    })
    .eq("id", id)
    .select("id, project_id");
  if (error) return dbError(error);
  if (!data?.length) return { ok: false, error: "Contract not found or not editable." };
  revalidate(id, data[0].project_id);
  return { ok: true, message: "Contract updated" };
}

export async function cancelAmc(id: string, reason: string): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, CAN.amc);
  if (denied) return denied;
  if (!reason.trim()) return { ok: false, error: "Give a reason for cancelling." };
  const { data, error } = await supabase
    .from("amc_contracts")
    .update({ status: "cancelled", cancel_reason: reason.trim() })
    .eq("id", id)
    .eq("status", "active")
    .select("id, project_id");
  if (error) return dbError(error);
  if (!data?.length) return { ok: false, error: "Contract not found or already cancelled." };
  revalidate(id, data[0].project_id);
  return { ok: true, message: "Contract cancelled · remaining visits skipped" };
}

/** A contract entered by mistake (managers; only while no visit is done). */
export async function deleteAmc(id: string): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, ["super_admin", "branch_manager"]);
  if (denied) return denied;
  const { data, error } = await supabase.from("amc_contracts").delete().eq("id", id).select("id, project_id");
  if (error) return dbError(error);
  if (!data?.length) return { ok: false, error: "Only contracts with no completed visit can be deleted." };
  revalidate(undefined, data[0].project_id);
  return { ok: true, message: "Contract deleted" };
}

async function visitUpdate(id: string, patch: Record<string, unknown>, message: string): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, CAN.amcVisits);
  if (denied) return denied;
  const { data, error } = await supabase.from("amc_visits").update(patch).eq("id", id).select("id, contract_id");
  if (error) return dbError(error);
  if (!data?.length) return { ok: false, error: "Visit not found or not editable." };
  revalidate(data[0].contract_id);
  revalidatePath("/dashboard/projects/[id]", "page");
  return { ok: true, message };
}

/** Done, with what was found and done on site. */
export async function completeVisit(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const id = str(formData.get("id"));
  const done_on = isoDate(formData.get("done_on"));
  if (!id) return { ok: false, error: "Missing visit id" };
  if (!done_on) return { ok: false, error: "Enter the date of the visit." };
  return visitUpdate(id, { status: "done", done_on, notes: str(formData.get("notes")) }, "Visit completed");
}

export async function skipVisit(id: string, reason: string): Promise<ActionResult> {
  if (!reason.trim()) return { ok: false, error: "Say why the visit was skipped." };
  return visitUpdate(id, { status: "skipped", notes: reason.trim() }, "Visit skipped");
}

/** Managers undo a visit marked done or skipped by mistake. */
export async function reopenVisit(id: string): Promise<ActionResult> {
  const { profile } = await getActor();
  const denied = deny(profile, ["super_admin", "branch_manager"]);
  if (denied) return denied;
  return visitUpdate(id, { status: "scheduled" }, "Visit reopened");
}

export async function rescheduleVisit(id: string, dueOn: string): Promise<ActionResult> {
  const due_on = isoDate(dueOn);
  if (!due_on) return { ok: false, error: "Enter a valid date." };
  return visitUpdate(id, { due_on }, "Visit rescheduled");
}

export async function assignVisit(id: string, assigneeId: string | null): Promise<ActionResult> {
  if (assigneeId && !UUID.test(assigneeId)) return { ok: false, error: "Unknown person." };
  return visitUpdate(id, { assigned_to: assigneeId || null }, assigneeId ? "Visit assigned" : "Visit unassigned");
}

/** An extra visit within the term (e.g. a call-out cleaning). */
export async function addVisit(contractId: string, dueOn: string): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, CAN.amcVisits);
  if (denied) return denied;
  const due_on = isoDate(dueOn);
  if (!due_on) return { ok: false, error: "Enter a valid date." };
  const { error } = await supabase
    .from("amc_visits")
    .insert({ contract_id: contractId, due_on, branch_id: 0, visit_no: 0 }); // numbered and placed by the database
  if (error) return dbError(error);
  revalidate(contractId);
  return { ok: true, message: "Extra visit scheduled" };
}
