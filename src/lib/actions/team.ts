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

  if (patch.is_active === true) {
    // Branch-scoped roles see nothing without a branch, so approve sign-ups only once one is set.
    const { data: member } = await supabase.from("profiles").select("role, branch_id").eq("id", id).single();
    const role = patch.role ?? member?.role;
    const branch = "branch_id" in patch ? patch.branch_id : member?.branch_id;
    if (role !== "super_admin" && branch == null) return { ok: false, error: "Assign a branch before activating this account." };
  }

  const clean: { role?: AppRole; branch_id?: number | null; is_active?: boolean } = {};
  if (patch.role) clean.role = patch.role;
  if ("branch_id" in patch) clean.branch_id = patch.branch_id ?? null;
  if (typeof patch.is_active === "boolean") clean.is_active = patch.is_active;
  const { error } = await supabase.from("profiles").update(clean).eq("id", id);
  if (error) return dbError(error);
  revalidatePath("/dashboard/team");
  return { ok: true, message: "Team member updated" };
}

export async function createStaff(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, ["super_admin"]);
  if (denied) return denied;

  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const fullName = String(formData.get("full_name") ?? "").trim();
  const role = String(formData.get("role") ?? "") as AppRole;
  const branchRaw = String(formData.get("branch_id") ?? "");
  const branchId = branchRaw ? Number(branchRaw) : null;
  const password = String(formData.get("password") ?? "");

  if (!(role in ROLE_LABELS)) return { ok: false, error: "Select a role." };
  if (role !== "super_admin" && !branchId) return { ok: false, error: "Select a branch for this role." };
  if (branchId != null && ![1, 2, 3, 4].includes(branchId)) return { ok: false, error: "Invalid branch" };
  if (password.length < 8) return { ok: false, error: "Temporary password must be at least 8 characters." };

  const { data, error } = await supabase.rpc("create_staff", {
    p_email: email,
    p_full_name: fullName,
    p_role: role,
    p_branch_id: role === "super_admin" ? null : branchId,
    p_password: password,
  });
  if (error) return error.code === "23505" ? { ok: false, error: "A user with this email already exists." } : dbError(error);
  revalidatePath("/dashboard/team");
  return { ok: true, id: data as string, message: `${fullName || email} can now sign in` };
}
