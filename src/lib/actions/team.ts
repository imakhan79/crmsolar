"use server";

import { revalidatePath } from "next/cache";
import { ROLE_LABELS } from "@/lib/constants";
import type { ActionResult, AppRole } from "@/lib/types";
import { dbError, deny, getActor } from "./_shared";

export async function updateMember(
  id: string,
  patch: { role?: AppRole; branch_id?: number | null; is_active?: boolean }
): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, ["super_admin"]);
  if (denied) return denied;
  if (patch.role && !(patch.role in ROLE_LABELS)) return { ok: false, error: "Invalid role" };
  if (patch.branch_id != null && ![1, 2, 3, 4].includes(patch.branch_id)) return { ok: false, error: "Invalid branch" };
  if (id === profile!.id && (patch.role && patch.role !== "super_admin" || patch.is_active === false))
    return { ok: false, error: "You cannot demote or deactivate yourself." };

  const { error } = await supabase.from("profiles").update(patch).eq("id", id);
  if (error) return dbError(error);
  revalidatePath("/dashboard/team");
  return { ok: true, message: "Team member updated" };
}
