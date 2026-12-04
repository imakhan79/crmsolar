import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { Profile } from "@/lib/types";
import { PageHeader } from "@/components/app/page-header";
import { TableSkeleton } from "@/components/app/skeletons";
import { TeamTable } from "./team-table";
import { AddStaffDialog } from "./add-staff-dialog";

export const metadata: Metadata = { title: "Team & Roles" };

// The title and a skeleton are part of the prefetched shell, so they show the moment a link is
// clicked; the live, per-user (RLS-filtered) data streams in behind Suspense.
export default function TeamPage() {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="Team & Roles" description="Add staff logins, approve sign-ups (assign a branch, then switch Active on), or deactivate leavers." />
          <TableSkeleton />
        </>
      }
    >
      <TeamContent />
    </Suspense>
  );
}

async function TeamContent() {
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
