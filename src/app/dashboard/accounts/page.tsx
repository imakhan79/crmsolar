import type { Metadata } from "next";
import { Suspense } from "react";
import { requireProfile, resolveBranchFilter } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { brandFromCode, brandName, branchName, CAN, orderBalance } from "@/lib/constants";
import type { Account } from "@/lib/types";
import { PageHeader } from "@/components/app/page-header";
import { ExportLink } from "@/components/app/export-link";
import { TableSkeleton } from "@/components/app/skeletons";
import { BranchFilter } from "@/components/app/branch-filter";
import { BrandFilter } from "@/components/app/brand-filter";
import { AccountDialog } from "./account-dialog";
import { AccountsTable, type AccountRow } from "./accounts-table";

export const metadata: Metadata = { title: "Dealer Accounts" };

// The title and a skeleton are part of the prefetched shell, so they show the moment a link is
// clicked; the live, per-user (RLS-filtered) data streams in behind Suspense.
export default function AccountsPage(props: PageProps<"/dashboard/accounts">) {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="Dealer & Customer Accounts" description="Loading…" />
          <TableSkeleton />
        </>
      }
    >
      <AccountsContent {...props} />
    </Suspense>
  );
}

async function AccountsContent({ searchParams }: PageProps<"/dashboard/accounts">) {
  const profile = await requireProfile();
  const sp = await searchParams;
  const branchId = resolveBranchFilter(profile, sp.branch);
  const brand = brandFromCode(sp.brand);
  const supabase = await createClient();

  let aq = supabase.from("accounts").select("*").order("is_active", { ascending: false }).order("name");
  let oq = supabase.from("sales_orders").select("account_id, status, total_pkr, paid_pkr, returned_pkr").neq("status", "cancelled");
  if (branchId) {
    aq = aq.eq("branch_id", branchId);
    oq = oq.eq("branch_id", branchId);
  }
  if (brand) {
    aq = aq.eq("brand", brand);
    oq = oq.eq("brand", brand);
  }
  const [{ data: accounts }, { data: orders }, { data: people }] = await Promise.all([
    aq,
    oq,
    supabase.from("profiles").select("id, full_name"),
  ]);

  const names = new Map((people ?? []).map((p) => [p.id, p.full_name as string]));
  const stats = new Map<string, { open: number; total: number; balance: number; count: number }>();
  for (const o of orders ?? []) {
    const s = stats.get(o.account_id) ?? { open: 0, total: 0, balance: 0, count: 0 };
    s.count++;
    if (o.status !== "quotation") {
      s.total += Number(o.total_pkr) - Number(o.returned_pkr);
      s.balance += orderBalance(o);
    }
    if (["quotation", "confirmed", "dispatched"].includes(o.status)) s.open++;
    stats.set(o.account_id, s);
  }
  const rows: AccountRow[] = ((accounts ?? []) as Account[]).map((a) => {
    const s = stats.get(a.id);
    return {
      ...a,
      credit_limit_pkr: Number(a.credit_limit_pkr),
      owner: a.assigned_to ? names.get(a.assigned_to) ?? null : null,
      openOrders: s?.open ?? 0,
      ordersTotal: s?.total ?? 0,
      balance: s?.balance ?? 0,
      hasOrders: (s?.count ?? 0) > 0,
    };
  });
  const canEdit = CAN.trade.includes(profile.role);
  const isSuperAdmin = profile.role === "super_admin";

  return (
    <>
      <PageHeader
        title="Dealer & Customer Accounts"
        description={`${brandName(brand)} · ${branchId ? branchName(branchId) : "all branches"} · who buys equipment, their credit terms and what they owe`}
      >
        <BrandFilter />
        {isSuperAdmin && <BranchFilter value={typeof sp.branch === "string" ? sp.branch : null} />}
        <ExportLink kind="accounts" searchParams={sp} />
        {canEdit && (
          <AccountDialog isSuperAdmin={isSuperAdmin} defaultBranchId={branchId ?? profile.branch_id} defaultBrand={brand ?? "ae_solar"} />
        )}
      </PageHeader>
      <AccountsTable
        rows={rows}
        canEdit={canEdit}
        isSuperAdmin={isSuperAdmin}
        showBranch={!branchId}
        showBrand={!brand}
        agentName={profile.full_name}
      />
    </>
  );
}
