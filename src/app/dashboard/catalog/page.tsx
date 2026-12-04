import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { Equipment } from "@/lib/types";
import { PageHeader } from "@/components/app/page-header";
import { TableSkeleton } from "@/components/app/skeletons";
import { CatalogTable } from "./catalog-table";
import { CatalogItemDialog } from "./catalog-item-dialog";

export const metadata: Metadata = { title: "Equipment Catalog" };

// The title and a skeleton are part of the prefetched shell, so they show the moment a link is
// clicked; the live, per-user (RLS-filtered) data streams in behind Suspense.
export default function CatalogPage() {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="Equipment Catalog" description="Panels, inverters, batteries, EV chargers and accessories for AE Power proposals and AE Solar orders. Prices apply to all branches; issued documents keep their original price." />
          <TableSkeleton />
        </>
      }
    >
      <CatalogContent />
    </Suspense>
  );
}

async function CatalogContent() {
  const profile = await requireProfile();
  if (profile.role !== "super_admin") redirect("/dashboard");
  const supabase = await createClient();
  const { data } = await supabase.from("equipment_catalog").select("*").order("type").order("brand").order("model");

  return (
    <>
      <PageHeader
        title="Equipment Catalog"
        description="Panels, inverters, batteries, EV chargers and accessories for AE Power proposals and AE Solar orders. Prices apply to all branches; issued documents keep their original price."
      >
        <CatalogItemDialog />
      </PageHeader>
      <CatalogTable items={(data ?? []) as Equipment[]} />
    </>
  );
}
