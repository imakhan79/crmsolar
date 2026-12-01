import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { Profile } from "@/lib/types";
import { PageHeader } from "@/components/app/page-header";
import { TeamTable } from "./team-table";

export const metadata: Metadata = { title: "Team & Roles" };

export default async function TeamPage() {
  const profile = await requireProfile();
  if (profile.role !== "super_admin") redirect("/dashboard");
  const supabase = await createClient();
  const { data } = await supabase
    .from("profiles")
    .select("id, full_name, email, phone, role, branch_id, is_active")
    .order("branch_id", { nullsFirst: true })
    .order("full_name");

  return (
    <>
      <PageHeader
        title="Team & Roles"
        description="Assign roles and branches. Staff accounts are created in Supabase Auth (Dashboard → Authentication → Add user); a profile is created automatically."
      />
      <TeamTable members={(data ?? []) as Profile[]} currentUserId={profile.id} />
    </>
  );
}
