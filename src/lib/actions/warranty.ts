"use server";

import { revalidatePath } from "next/cache";
import { CAN } from "@/lib/constants";
import type { ActionResult } from "@/lib/types";
import { dbError, deny, getActor, isoDate, str } from "./_shared";

/** Register one or more serials (newline/comma separated) against a project. */
export async function registerEquipment(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, CAN.editWarranty);
  if (denied) return denied;

  const project_id = str(formData.get("project_id"));
  const equipment_id = str(formData.get("equipment_id"));
  const rawInstalled = str(formData.get("installed_on"));
  const installed_on = rawInstalled ? isoDate(rawInstalled) : new Date().toISOString().slice(0, 10);
  if (!installed_on) return { ok: false, error: "Enter a valid installation date." };
  const serials = (str(formData.get("serials")) ?? "")
    .split(/[\s,;]+/)
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
  if (!project_id || !equipment_id || !serials.length)
    return { ok: false, error: "Project, equipment model and at least one serial are required." };
  if (new Set(serials).size !== serials.length) return { ok: false, error: "Duplicate serials in the list." };

  const [{ data: project }, { data: equipment }] = await Promise.all([
    supabase.from("projects").select("id, branch_id").eq("id", project_id).single(),
    supabase.from("equipment_catalog").select("id, warranty_years").eq("id", equipment_id).single(),
  ]);
  if (!project || !equipment) return { ok: false, error: "Project or equipment not found." };

  const expires = new Date(`${installed_on}T00:00:00Z`);
  expires.setUTCFullYear(expires.getUTCFullYear() + equipment.warranty_years);

  const { error } = await supabase.from("equipment_units").insert(
    serials.map((serial_no) => ({
      project_id,
      branch_id: project.branch_id,
      equipment_id,
      serial_no,
      batch_no: str(formData.get("batch_no")),
      installed_on,
      warranty_expires_on: expires.toISOString().slice(0, 10),
      notes: str(formData.get("notes")),
    }))
  );
  if (error) return dbError(error);
  revalidatePath("/dashboard/warranty");
  return { ok: true, message: `${serials.length} serial(s) registered` };
}

export async function deleteEquipmentUnit(id: string): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, ["super_admin", "branch_manager"]);
  if (denied) return denied;
  const { data, error } = await supabase.from("equipment_units").delete().eq("id", id).select("id");
  if (error) return dbError(error);
  if (!data?.length) return { ok: false, error: "Not found or not permitted." };
  revalidatePath("/dashboard/warranty");
  return { ok: true, message: "Serial removed" };
}
