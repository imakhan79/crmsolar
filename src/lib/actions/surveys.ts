"use server";

import { revalidatePath } from "next/cache";
import { CAN, ROOF_TYPES } from "@/lib/constants";
import type { ActionResult, RoofType } from "@/lib/types";
import { dbError, deny, getActor, num, pktDateTime, str } from "./_shared";

function revalidate() {
  revalidatePath("/dashboard/surveys");
  revalidatePath("/dashboard/surveys/[id]", "page");
  revalidatePath("/dashboard/leads");
  revalidatePath("/dashboard/leads/[id]", "page");
  revalidatePath("/dashboard");
}

export async function scheduleSurvey(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, CAN.editSurveys);
  if (denied) return denied;

  const lead_id = str(formData.get("lead_id"));
  const scheduled = pktDateTime(formData.get("scheduled_at"));
  if (!lead_id || !scheduled) return { ok: false, error: "Select a lead and a valid date/time." };

  const { data: lead, error: leadErr } = await supabase.from("leads").select("id, branch_id, stage").eq("id", lead_id).single();
  if (leadErr || !lead) return { ok: false, error: "Lead not found." };

  const { data, error } = await supabase
    .from("site_surveys")
    .insert({
      lead_id,
      branch_id: lead.branch_id,
      scheduled_at: scheduled,
      surveyor_id: str(formData.get("surveyor_id")),
    })
    .select("id")
    .single();
  if (error) return dbError(error);

  if (lead.stage === "new_inquiry") {
    await supabase.from("leads").update({ stage: "site_survey_scheduled" }).eq("id", lead_id);
  }
  revalidate();
  return { ok: true, id: data.id, message: "Survey scheduled" };
}

export async function saveSurvey(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, CAN.editSurveys);
  if (denied) return denied;

  const id = str(formData.get("id"));
  if (!id) return { ok: false, error: "Missing survey id" };
  const roof = str(formData.get("roof_type")) as RoofType | null;
  if (roof && !ROOF_TYPES.some((r) => r.value === roof)) return { ok: false, error: "Invalid roof type" };

  const azimuth = num(formData.get("azimuth_deg"));
  const tilt = num(formData.get("tilt_deg"));
  if (azimuth != null && (azimuth < 0 || azimuth > 360)) return { ok: false, error: "Azimuth must be 0–360°" };
  if (tilt != null && (tilt < 0 || tilt > 90)) return { ok: false, error: "Tilt must be 0–90°" };

  const earthing = str(formData.get("earthing_feasible"));
  const markComplete = formData.get("complete") === "on";

  const { data, error } = await supabase
    .from("site_surveys")
    .update({
      roof_type: roof,
      shadow_free_sqft: num(formData.get("shadow_free_sqft")),
      azimuth_deg: azimuth,
      tilt_deg: tilt,
      dc_cable_run_m: num(formData.get("dc_cable_run_m")),
      earthing_feasible: earthing === "yes" ? true : earthing === "no" ? false : null,
      earthing_notes: str(formData.get("earthing_notes")),
      structure_notes: str(formData.get("structure_notes")),
      ...(markComplete ? { status: "completed" } : {}),
    })
    .eq("id", id)
    .select("lead_id")
    .single();
  if (error) return dbError(error);

  if (markComplete) {
    await supabase
      .from("leads")
      .update({ stage: "survey_completed" })
      .eq("id", data.lead_id)
      .in("stage", ["new_inquiry", "site_survey_scheduled"]);
  }
  revalidate();
  return { ok: true, message: markComplete ? "Survey completed" : "Survey saved" };
}

export async function setEngineeringSignoff(id: string, signoff: boolean): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, CAN.signOffSurvey);
  if (denied) return denied;

  if (signoff) {
    const { data: s } = await supabase
      .from("site_surveys")
      .select("roof_type, shadow_free_sqft, earthing_feasible")
      .eq("id", id)
      .single();
    if (!s?.roof_type || !s.shadow_free_sqft || s.earthing_feasible == null)
      return { ok: false, error: "Roof type, shadow-free area and earthing feasibility are required before sign-off." };
  }

  const { data, error } = await supabase
    .from("site_surveys")
    .update({
      engineering_signoff: signoff,
      signed_off_by: signoff ? profile!.id : null,
      signed_off_at: signoff ? new Date().toISOString() : null,
    })
    .eq("id", id)
    .select("id");
  if (error) return dbError(error);
  if (!data?.length) return { ok: false, error: "Survey not editable." };
  revalidate();
  return { ok: true, message: signoff ? "Engineering sign-off recorded" : "Sign-off withdrawn" };
}

/** Records storage paths after the browser uploads directly to the private `site-surveys` bucket. */
export async function attachSurveyFiles(id: string, kind: "photo" | "sld", paths: string[]): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, CAN.editSurveys);
  if (denied) return denied;

  const { data: s, error: readErr } = await supabase
    .from("site_surveys")
    .select("branch_id, roof_photo_paths")
    .eq("id", id)
    .single();
  if (readErr || !s) return { ok: false, error: "Survey not found." };

  const prefix = `${s.branch_id}/${id}/`;
  if (paths.some((p) => !p.startsWith(prefix))) return { ok: false, error: "Invalid file path." };

  const update =
    kind === "photo"
      ? { roof_photo_paths: [...(s.roof_photo_paths ?? []), ...paths] }
      : { sld_path: paths[paths.length - 1] };

  const { error } = await supabase.from("site_surveys").update(update).eq("id", id);
  if (error) return dbError(error);
  revalidate();
  return { ok: true, message: kind === "photo" ? "Photos uploaded" : "SLD uploaded" };
}
