import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { Profile } from "@/lib/types";
import { PageHeader } from "@/components/app/page-header";
import { TeamTable } from "./team-table";
import { AddStaffDialog } from "./add-staff-dialog";

// Live, per-user CRM data (RLS-filtered): loads per request, not prerendered for instant navigation.
export const instant = false;

export const metadata: Metadata = { title: "Team & Roles" };

export default async function TeamPage() {
  const profile = await requireProfile();
  if (profile.role !== "super_admin") redirect("/dashboard");
  const supabase = await createClient();
  const { data } = await supabase
    .from("profiles")
    .select("id, full_name, email, phone, role, branch_id, is_active")
    .order("is_active") // sign-ups awaiting approval first
    .order("branch_id", { nullsFirst: true })
    .order("full_name");

  return (
    <>
      <PageHeader
        title="Team & Roles"
        description="Add staff logins, approve sign-ups (assign a branch, then switch Active on), or deactivate leavers."
      >
        <AddStaffDialog />
      </PageHeader>
      <TeamTable members={(data ?? []) as Profile[]} currentUserId={profile.id} />
    </>
  );
}
