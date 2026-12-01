"use server";

import { revalidatePath } from "next/cache";
import { CAN, INSTALLATION_STAGES, NET_METERING_STAGES } from "@/lib/constants";
import type { ActionResult, InstallationStage, NetMeteringStage } from "@/lib/types";
import { dbError, deny, getActor } from "./_shared";

function revalidate() {
  revalidatePath("/dashboard/projects");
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
  revalidate();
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
  revalidate();
  return { ok: true, message: "Net metering stage updated" };
}

export async function assignProjectTeam(
  id: string,
  team: { engineer_id?: string | null; coordinator_id?: string | null }
): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, CAN.editProjects);
  if (denied) return denied;
  const { error } = await supabase.from("projects").update(team).eq("id", id);
  if (error) return dbError(error);
  revalidate();
  return { ok: true, message: "Team updated" };
}
