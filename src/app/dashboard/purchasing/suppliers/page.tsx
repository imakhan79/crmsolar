import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { CAN, OPEN_PO_STATUSES } from "@/lib/constants";
import type { PoStatus, Supplier } from "@/lib/types";
import { PageHeader } from "@/components/app/page-header";
import { TableSkeleton } from "@/components/app/skeletons";
import { buttonVariants } from "@/components/ui/button";
import { SupplierDialog } from "./supplier-dialog";
import { SuppliersTable, type SupplierRow } from "./suppliers-table";

export const metadata: Metadata = { title: "Suppliers" };

export default function SuppliersPage() {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="Suppliers" description="Loading…" />
          <TableSkeleton />
        </>
      }
    >
      <SuppliersContent />
    </Suspense>
  );
}

async function SuppliersContent() {
  const profile = await requireProfile();
  if (!CAN.purchasing.includes(profile.role)) redirect("/dashboard");
  const supabase = await createClient();
  const [{ data: suppliers }, { data: pos }] = await Promise.all([
    supabase.from("suppliers").select("*").order("is_active", { ascending: false }).order("name"),
    supabase.from("purchase_orders").select("supplier_id, status, total_pkr"),
  ]);
  const rows: SupplierRow[] = ((suppliers ?? []) as Supplier[]).map((s) => {
    const mine = (pos ?? []).filter((p) => p.supplier_id === s.id);
    return {
      ...s,
      openPos: mine.filter((p) => OPEN_PO_STATUSES.includes(p.status as PoStatus)).length,
      purchased: mine.filter((p) => !["draft", "cancelled"].includes(p.status)).reduce((t, p) => t + Number(p.total_pkr), 0),
    };
  });

  return (
    <>
      <Link href="/dashboard/purchasing" className={buttonVariants({ variant: "ghost", className: "-ml-2 self-start" })}>
        <ArrowLeft /> Purchase orders
      </Link>
      <PageHeader title="Suppliers" description="Who you buy stock from · shared by every branch; totals cover the POs you can see">
        <SupplierDialog />
      </PageHeader>
      <SuppliersTable rows={rows} />
    </>
  );
}
