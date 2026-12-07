import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { requireProfile, resolveBranchFilter } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { brandFromCode, brandName, branchName, CAN, ORDER_STATUSES, orderBalance } from "@/lib/constants";
import { formatDate, formatPKR } from "@/lib/format";
import type { OrderStatus } from "@/lib/types";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/app/page-header";
import { ExportLink } from "@/components/app/export-link";
import { TableSkeleton } from "@/components/app/skeletons";
import { BranchFilter } from "@/components/app/branch-filter";
import { BrandFilter } from "@/components/app/brand-filter";
import { BrandBadge } from "@/components/app/brand";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { NewOrderDialog } from "./new-order-dialog";
import { OrderStatusBadge, PaymentBadge } from "./order-status-badge";

export const metadata: Metadata = { title: "Sales Orders" };

// The title and a skeleton are part of the prefetched shell, so they show the moment a link is
// clicked; the live, per-user (RLS-filtered) data streams in behind Suspense.
export default function OrdersPage(props: PageProps<"/dashboard/orders">) {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="Sales Orders" description="Loading…" />
          <TableSkeleton />
        </>
      }
    >
      <OrdersContent {...props} />
    </Suspense>
  );
}

const VIEWS = [
  { value: "open", label: "Open" },
  ...ORDER_STATUSES,
  { value: "all", label: "All" },
] as const;

async function OrdersContent({ searchParams }: PageProps<"/dashboard/orders">) {
  const profile = await requireProfile();
  const sp = await searchParams;
  const branchId = resolveBranchFilter(profile, sp.branch);
  const brand = brandFromCode(sp.brand);
  const view = VIEWS.find((v) => v.value === sp.status)?.value ?? "open";
  const accountId = typeof sp.account === "string" && /^[0-9a-f-]{36}$/.test(sp.account) ? sp.account : null;
  const supabase = await createClient();

  let q = supabase
    .from("sales_orders")
    .select("id, order_no, brand, branch_id, status, total_pkr, paid_pkr, returned_pkr, created_at, valid_until, account:accounts(id, name, city)")
    .order("created_at", { ascending: false })
    .limit(500);
  if (branchId) q = q.eq("branch_id", branchId);
  if (brand) q = q.eq("brand", brand);
  if (accountId) q = q.eq("account_id", accountId);
  if (view === "open") q = q.in("status", ["quotation", "confirmed", "dispatched"]);
  else if (view !== "all") q = q.eq("status", view);

  let aq = supabase.from("accounts").select("id, name, city, brand, branch_id").eq("is_active", true).order("name");
  if (branchId) aq = aq.eq("branch_id", branchId);
  if (brand) aq = aq.eq("brand", brand);
  const [{ data: orders }, { data: accounts }] = await Promise.all([q, aq]);

  const canEdit = CAN.trade.includes(profile.role);
  const account = accountId ? (orders ?? []).map((o) => o.account as unknown as { id: string; name: string } | null).find((a) => a?.id === accountId) : null;
  const href = (status: string, keepAccount = true) => {
    const p = new URLSearchParams();
    for (const k of ["branch", "brand", "account"] as const) {
      if (k === "account" && !keepAccount) continue;
      if (typeof sp[k] === "string") p.set(k, sp[k] as string);
    }
    if (status !== "open") p.set("status", status);
    return `/dashboard/orders${p.size ? `?${p}` : ""}`;
  };
  const openValue = (orders ?? [])
    .filter((o) => ["confirmed", "dispatched"].includes(o.status))
    .reduce((s, o) => s + Math.max(orderBalance(o), 0), 0);

  return (
    <>
      <PageHeader
        title="Sales Orders"
        description={`${brandName(brand)} · ${branchId ? branchName(branchId) : "all branches"}${account ? ` · ${account.name}` : ""} · quotation → confirmed → dispatched → delivered`}
      >
        <BrandFilter />
        {profile.role === "super_admin" && <BranchFilter value={typeof sp.branch === "string" ? sp.branch : null} />}
        <ExportLink kind="orders" searchParams={{ ...sp, status: view }} />
        {canEdit && (
          <NewOrderDialog
            defaultAccountId={accountId ?? undefined}
            accounts={(accounts ?? []).map((a) => ({
              id: a.id,
              label: `${a.name}${a.city ? ` · ${a.city}` : ""}${branchId ? "" : ` · ${branchName(a.branch_id)}`}${brand ? "" : ` · ${brandName(a.brand)}`}`,
            }))}
          />
        )}
      </PageHeader>

      <div className="flex flex-wrap items-center gap-3">
        <div className="inline-flex flex-wrap rounded-lg border p-0.5">
          {VIEWS.map((v) => (
            <Link
              key={v.value}
              href={href(v.value)}
              className={cn(
                "rounded-md px-3 py-1 text-sm transition-colors",
                view === v.value ? "bg-primary font-medium text-primary-foreground" : "text-muted-foreground hover:text-foreground"
              )}
            >
              {v.label}
            </Link>
          ))}
        </div>
        {accountId && (
          <Link href={href(view, false)} className="text-sm text-primary hover:underline">
            Show all accounts
          </Link>
        )}
        {openValue > 0 && (
          <span className="ml-auto text-sm text-muted-foreground">
            Outstanding on confirmed/dispatched: <b className="tabular-nums text-foreground">{formatPKR(openValue)}</b>
          </span>
        )}
      </div>

      <Card className="overflow-x-auto p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Order #</TableHead>
              <TableHead>Account</TableHead>
              {!brand && <TableHead>Company</TableHead>}
              {!branchId && <TableHead>Branch</TableHead>}
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Total</TableHead>
              <TableHead className="text-right">Balance</TableHead>
              <TableHead>Date</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(orders ?? []).length === 0 && (
              <TableRow>
                <TableCell colSpan={8} className="py-8 text-center text-muted-foreground">No orders in this view.</TableCell>
              </TableRow>
            )}
            {(orders ?? []).map((o) => {
              const acc = o.account as unknown as { id: string; name: string; city: string | null } | null;
              const total = Number(o.total_pkr);
              const paid = Number(o.paid_pkr);
              const net = total - Number(o.returned_pkr);
              const balance = orderBalance(o);
              const counts = !["quotation", "cancelled"].includes(o.status);
              return (
                <TableRow key={o.id}>
                  <TableCell>
                    <Link href={`/dashboard/orders/${o.id}`} className="font-mono text-xs font-medium text-primary hover:underline">
                      {o.order_no}
                    </Link>
                  </TableCell>
                  <TableCell>
                    {acc ? (
                      <Link href={`/dashboard/accounts/${acc.id}`} className="font-medium hover:text-primary hover:underline">{acc.name}</Link>
                    ) : null}
                    {acc?.city && <div className="text-xs text-muted-foreground">{acc.city}</div>}
                  </TableCell>
                  {!brand && <TableCell><BrandBadge brand={o.brand} /></TableCell>}
                  {!branchId && <TableCell>{branchName(o.branch_id)}</TableCell>}
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      <OrderStatusBadge status={o.status as OrderStatus} />
                      {counts && <PaymentBadge total={net} paid={paid} />}
                    </div>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{formatPKR(total)}</TableCell>
                  <TableCell className="text-right tabular-nums">{counts && balance !== 0 ? (balance < 0 ? `Refund ${formatPKR(-balance)}` : formatPKR(balance)) : "—"}</TableCell>
                  <TableCell className="text-sm">{formatDate(o.created_at)}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Card>
      {(orders ?? []).length === 500 && <p className="text-xs text-muted-foreground">Showing the latest 500 orders.</p>}
    </>
  );
}
