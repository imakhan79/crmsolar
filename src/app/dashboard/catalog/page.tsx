import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { Equipment } from "@/lib/types";
import { PageHeader } from "@/components/app/page-header";
import { CatalogTable } from "./catalog-table";
import { CatalogItemDialog } from "./catalog-item-dialog";

// Live, per-user CRM data (RLS-filtered): loads per request, not prerendered for instant navigation.
export const instant = false;

export const metadata: Metadata = { title: "Equipment Catalog" };

export default async function CatalogPage() {
  const profile = await requireProfile();
  if (profile.role !== "super_admin") redirect("/dashboard");
  const supabase = await createClient();
  const { data } = await supabase.from("equipment_catalog").select("*").order("type").order("brand").order("model");

  return (
    <>
      <PageHeader
        title="Equipment Catalog"
        description="Panels, inverters and batteries offered in proposals. Prices apply to all branches; issued proposals keep their original price."
      >
        <CatalogItemDialog />
      </PageHeader>
      <CatalogTable items={(data ?? []) as Equipment[]} />
    </>
  );
}
