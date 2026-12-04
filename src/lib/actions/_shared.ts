import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult, AppRole, Profile } from "@/lib/types";

export async function getActor() {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getClaims();
  const userId = auth?.claims.sub;
  if (!userId) return { supabase, profile: null as Profile | null };
  const { data } = await supabase
    .from("profiles")
    .select("id, full_name, email, phone, role, branch_id, is_active")
    .eq("id", userId)
    .single();
  return { supabase, profile: (data as Profile | null) ?? null };
}

export function deny(profile: Profile | null, roles: AppRole[]): ActionResult | null {
  if (!profile || !profile.is_active) return { ok: false, error: "You are not signed in." };
  if (!roles.includes(profile.role)) return { ok: false, error: "Your role does not allow this action." };
  return null;
}

/** Non-super-admins always write to their own branch. */
export function branchFor(profile: Profile, requested: FormDataEntryValue | number | null | undefined) {
  if (profile.role === "super_admin") {
    const n = Number(requested);
    return Number.isInteger(n) && n >= 1 && n <= 4 ? n : null;
  }
  return profile.branch_id;
}

export const str = (v: FormDataEntryValue | null) => {
  const s = typeof v === "string" ? v.trim() : "";
  return s.length ? s : null;
};
export const num = (v: FormDataEntryValue | null) => {
  const s = typeof v === "string" ? v.trim() : "";
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};

export function dbError(error: { message: string; code?: string } | null): ActionResult {
  if (!error) return { ok: false, error: "Unknown error" };
  if (error.code === "42501" || /row-level security/i.test(error.message))
    return { ok: false, error: "Permission denied for this branch or role." };
  if (error.code === "23505") return { ok: false, error: "A record with this value already exists." };
  if (error.code === "23514") return { ok: false, error: "A value failed validation (check numbers and the 14-digit reference)." };
  return { ok: false, error: error.message };
}

/** Validates a `YYYY-MM-DD` date input; returns null when missing or malformed. */
export function isoDate(v: FormDataEntryValue | null): string | null {
  const s = str(v);
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  return Number.isNaN(new Date(`${s}T00:00:00Z`).getTime()) ? null : s;
}

/** Validates a `datetime-local` input (PKT) and returns an ISO timestamp, or null. */
export function pktDateTime(v: FormDataEntryValue | null): string | null {
  const s = str(v);
  if (!s || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(s)) return null;
  const d = new Date(`${s.length === 16 ? `${s}:00` : s}+05:00`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
