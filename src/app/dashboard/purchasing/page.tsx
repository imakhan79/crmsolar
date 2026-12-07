import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { Truck } from "lucide-react";
import { requireProfile, resolveBranchFilter } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { branchName, CAN, OPEN_PO_STATUSES, PO_STATUSES } from "@/lib/constants";
import { formatDate, formatPKR } from "@/lib/format";
import type { PoStatus } from "@/lib/types";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/app/page-header";
import { TableSkeleton } from "@/components/app/skeletons";
import { BranchFilter } from "@/components/app/branch-filter";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { NewPoDialog } from "./new-po-dialog";
import { PoStatusBadge } from "./po-status-badge";

export const metadata: Metadata = { title: "Purchase Orders" };

// The title and a skeleton are part of the prefetched shell; the live, per-user (RLS-filtered)
// data streams in behind Suspense.
export default function PurchasingPage(props: PageProps<"/dashboard/purchasing">) {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="Purchase Orders" description="Loading…" />
          <TableSkeleton />
        </>
      }
    >
      <PurchasingContent {...props} />
    </Suspense>
  );
}

const VIEWS = [{ value: "open", label: "Open" }, ...PO_STATUSES, { value: "all", label: "All" }] as const;

async function PurchasingContent({ searchParams }: PageProps<"/dashboard/purchasing">) {
  const profile = await requireProfile();
  if (!CAN.purchasing.includes(profile.role)) redirect("/dashboard");
  const sp = await searchParams;
  const branchId = resolveBranchFilter(profile, sp.branch);
  const view = VIEWS.find((v) => v.value === sp.status)?.value ?? "open";
  const supplierId = typeof sp.supplier === "string" && /^[0-9a-f-]{36}$/.test(sp.supplier) ? sp.supplier : null;
  const supabase = await createClient();

  let q = supabase
    .from("purchase_orders")
    .select("id, po_no, branch_id, status, total_pkr, expected_on, supplier_ref, created_at, supplier:suppliers(id, name), items:purchase_order_items(qty, received_qty)")
    .order("created_at", { ascending: false })
    .limit(500);
  if (branchId) q = q.eq("branch_id", branchId);
  if (supplierId) q = q.eq("supplier_id", supplierId);
  if (view === "open") q = q.in("status", OPEN_PO_STATUSES);
  else if (view !== "all") q = q.eq("status", view);
  const [{ data: pos }, { data: suppliers }] = await Promise.all([
    q,
    supabase.from("suppliers").select("id, name").eq("is_active", true).order("name"),
  ]);

  const supplier = supplierId ? (suppliers ?? []).find((s) => s.id === supplierId) : null;
  const href = (status: string, keepSupplier = true) => {
    const p = new URLSearchParams();
    if (typeof sp.branch === "string") p.set("branch", sp.branch);
    if (keepSupplier && supplierId) p.set("supplier", supplierId);
    if (status !== "open") p.set("status", status);
    return `/dashboard/purchasing${p.size ? `?${p}` : ""}`;
  };
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Karachi" });
  const onOrder = (pos ?? [])
    .filter((p) => ["ordered", "partially_received"].includes(p.status))
    .reduce((s, p) => s + Number(p.total_pkr), 0);

  return (
    <>
      <PageHeader
        title="Purchase Orders"
        description={`${branchId ? branchName(branchId) : "All branches"}${supplier ? ` · ${supplier.name}` : ""} · draft → ordered → received; receiving adds the goods to the branch's stock`}
      >
        {profile.role === "super_admin" && <BranchFilter value={typeof sp.branch === "string" ? sp.branch : null} />}
        <Link href="/dashboard/purchasing/suppliers" className={buttonVariants({ variant: "outline" })}>
          <Truck /> Suppliers
        </Link>
        <NewPoDialog
          suppliers={suppliers ?? []}
          isSuperAdmin={profile.role === "super_admin"}
          defaultBranchId={branchId ?? profile.branch_id ?? 1}
          defaultSupplierId={supplierId ?? undefined}
        />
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
        {supplierId && (
          <Link href={href(view, false)} className="text-sm text-primary hover:underline">
            Show all suppliers
          </Link>
        )}
        {onOrder > 0 && (
          <span className="ml-auto text-sm text-muted-foreground">
            On order (placed, not yet closed): <b className="tabular-nums text-foreground">{formatPKR(onOrder)}</b>
          </span>
        )}
      </div>

      <Card className="overflow-x-auto p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>PO #</TableHead>
              <TableHead>Supplier</TableHead>
              {!branchId && <TableHead>Branch</TableHead>}
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Received</TableHead>
              <TableHead className="text-right">Total</TableHead>
              <TableHead>Expected</TableHead>
              <TableHead>Created</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(pos ?? []).length === 0 && (
              <TableRow>
                <TableCell colSpan={8} className="py-8 text-center text-muted-foreground">No purchase orders in this view.</TableCell>
              </TableRow>
            )}
            {(pos ?? []).map((p) => {
              const sup = p.supplier as unknown as { id: string; name: string } | null;
              const items = (p.items ?? []) as { qty: number; received_qty: number }[];
              const ordered = items.reduce((s, i) => s + i.qty, 0);
              const received = items.reduce((s, i) => s + i.received_qty, 0);
              const late = !!p.expected_on && p.expected_on < today && ["ordered", "partially_received"].includes(p.status);
              return (
                <TableRow key={p.id}>
                  <TableCell>
                    <Link href={`/dashboard/purchasing/${p.id}`} className="font-mono text-xs font-medium text-primary hover:underline">
                      {p.po_no}
                    </Link>
                    {p.supplier_ref && <div className="text-xs text-muted-foreground">Ref {p.supplier_ref}</div>}
                  </TableCell>
                  <TableCell className="font-medium">{sup?.name}</TableCell>
                  {!branchId && <TableCell>{branchName(p.branch_id)}</TableCell>}
                  <TableCell><PoStatusBadge status={p.status as PoStatus} /></TableCell>
                  <TableCell className="text-right tabular-nums">{ordered ? `${received} / ${ordered}` : "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatPKR(p.total_pkr)}</TableCell>
                  <TableCell className={late ? "text-sm font-medium text-primary" : "text-sm"}>
                    {p.expected_on ? formatDate(p.expected_on) : "—"}
                    {late && " · late"}
                  </TableCell>
                  <TableCell className="text-sm">{formatDate(p.created_at)}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Card>
      {(pos ?? []).length === 500 && <p className="text-xs text-muted-foreground">Showing the latest 500 purchase orders.</p>}
    </>
  );
}
