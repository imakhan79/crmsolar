import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import type { AppRole, Profile } from "@/lib/types";

/** Current user's profile (deduped per request). Redirects to /login when signed out. */
export const requireProfile = cache(async (): Promise<Profile> => {
  // Auth is always checked per request, never prerendered into the cached shell.
  // Supabase compares the session expiry with the current time, and everything
  // after this (pages computing "days in stage", SLA timers) needs a real "now".
  await connection();
  const supabase = await createClient();
  // Verified locally against the signing keys (no Auth server round trip); the profile
  // query below still enforces is_active on every request.
  const { data: auth } = await supabase.auth.getClaims();
  const userId = auth?.claims.sub;
  if (!userId) redirect("/login");

  const { data: profile } = await supabase
    .from("profiles")
    .select("id, full_name, email, phone, role, branch_id, is_active")
    .eq("id", userId)
    .single();

  if (!profile || !profile.is_active) redirect("/login?error=inactive");
  return profile as Profile;
});

export function hasRole(profile: Pick<Profile, "role">, roles: AppRole[]) {
  return roles.includes(profile.role);
}

/**
 * Resolve the branch filter for list pages.
 * Super admins may choose any branch (or all); everyone else is pinned to their own branch.
 * RLS enforces the same rule in the database.
 */
export function resolveBranchFilter(profile: Profile, requested?: string | string[]): number | null {
  if (profile.role !== "super_admin") return profile.branch_id;
  return branchFromCode(requested);
}

/** Branch id for a ?branch= code (LHR, ISB, GRW, KHI), or null for none/unknown. */
export function branchFromCode(requested?: string | string[]): number | null {
  const code = Array.isArray(requested) ? requested[0] : requested;
  const map: Record<string, number> = { LHR: 1, ISB: 2, GRW: 3, KHI: 4 };
  return code && map[code] ? map[code] : null;
}
