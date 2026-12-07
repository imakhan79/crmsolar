"use server";

import { revalidatePath } from "next/cache";
import { CAN, INSTALLATION_STAGES, NET_METERING_STAGES, PAYMENT_METHODS, PROJECT_PAYMENT_STAGES } from "@/lib/constants";
import type { ActionResult, InstallationStage, NetMeteringStage, PaymentMethod, ProjectPaymentStage } from "@/lib/types";
import { dbError, deny, getActor, isoDate, num, str } from "./_shared";

function revalidate(id?: string) {
  revalidatePath("/dashboard/projects");
  if (id) revalidatePath(`/dashboard/projects/${id}`);
  revalidatePath("/dashboard");
}

export async function setInstallationStage(id: string, stage: InstallationStage): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, ["super_admin", "branch_manager", "engineer"]);
  if (denied) return denied;
  if (!INSTALLATION_STAGES.some((s) => s.value === stage)) return { ok: false, error: "Invalid stage" };

  const { data, error } = await supabase.from("projects").update({ installation_stage: stage }).eq("id", id).select("id");
  if (error) return dbError(error);
  if (!data?.length) return { ok: false, error: "Project not editable." };
  revalidate(id);
  return { ok: true, message: "Installation milestone updated" };
}

export async function setNetMeteringStage(id: string, stage: NetMeteringStage): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, ["super_admin", "branch_manager", "net_metering_coord"]);
  if (denied) return denied;
  if (!NET_METERING_STAGES.some((s) => s.value === stage)) return { ok: false, error: "Invalid stage" };

  const { data, error } = await supabase.from("projects").update({ net_metering_stage: stage }).eq("id", id).select("id");
  if (error) return dbError(error);
  if (!data?.length) return { ok: false, error: "Project not editable." };
  revalidate(id);
  return { ok: true, message: "Net metering stage updated" };
}

export async function assignProjectTeam(
  id: string,
  team: { engineer_id?: string | null; coordinator_id?: string | null }
): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, CAN.editProjects);
  if (denied) return denied;
  // Only the two team columns are writable here, whatever the caller sends.
  const patch: { engineer_id?: string | null; coordinator_id?: string | null } = {};
  if ("engineer_id" in team) patch.engineer_id = team.engineer_id || null;
  if ("coordinator_id" in team) patch.coordinator_id = team.coordinator_id || null;
  if (!Object.keys(patch).length) return { ok: false, error: "Nothing to update" };
  const { data, error } = await supabase.from("projects").update(patch).eq("id", id).select("id");
  if (error) return dbError(error);
  if (!data?.length) return { ok: false, error: "Project not editable." };
  revalidate(id);
  return { ok: true, message: "Team updated" };
}

/** One customer receipt against a project; the project's received total is their sum. */
export async function addProjectPayment(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, CAN.projectPayments);
  if (denied) return denied;
  const project_id = str(formData.get("project_id"));
  const amount_pkr = num(formData.get("amount_pkr"));
  const paid_on = isoDate(formData.get("paid_on"));
  const method = str(formData.get("method")) as PaymentMethod | null;
  const stage = str(formData.get("stage")) as ProjectPaymentStage | null;
  if (!project_id) return { ok: false, error: "Missing project id" };
  if (amount_pkr == null || amount_pkr <= 0) return { ok: false, error: "Enter an amount above zero." };
  if (!paid_on) return { ok: false, error: "Enter the date received." };
  if (!method || !PAYMENT_METHODS.some((m) => m.value === method)) return { ok: false, error: "Select how it was paid." };
  if (!stage || !PROJECT_PAYMENT_STAGES.some((s) => s.value === stage)) return { ok: false, error: "Select what the payment is for." };
  const { error } = await supabase.from("project_payments").insert({
    project_id,
    branch_id: 0, // set from the project by a database trigger
    amount_pkr,
    paid_on,
    method,
    stage,
    reference: str(formData.get("reference")),
  });
  if (error) return dbError(error);
  revalidate(project_id);
  return { ok: true, message: "Payment recorded" };
}

/** Removes a mistaken payment entry (branch managers). Entries are never edited. */
export async function deleteProjectPayment(projectId: string, paymentId: string): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, ["super_admin", "branch_manager"]);
  if (denied) return denied;
  const { data, error } = await supabase.from("project_payments").delete().eq("id", paymentId).select("id");
  if (error) return dbError(error);
  if (!data?.length) return { ok: false, error: "Payment not found or not permitted." };
  revalidate(projectId);
  return { ok: true, message: "Payment removed" };
}

/** Variations and extra work change the agreed price (branch managers; never below what is received). */
export async function setContractValue(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, ["super_admin", "branch_manager"]);
  if (denied) return denied;
  const id = str(formData.get("project_id"));
  const value = num(formData.get("contract_value_pkr"));
  if (!id) return { ok: false, error: "Missing project id" };
  if (value == null || value < 0) return { ok: false, error: "Enter a contract value of zero or more." };
  const { data, error } = await supabase.from("projects").update({ contract_value_pkr: value }).eq("id", id).select("id");
  if (error) return dbError(error);
  if (!data?.length) return { ok: false, error: "Project not editable." };
  revalidate(id);
  return { ok: true, message: "Contract value updated" };
}
