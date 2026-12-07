import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { requireProfile, resolveBranchFilter } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { BRANCHES, branchName, CAN, STOCK_MOVE_KINDS, labelOf } from "@/lib/constants";
import { formatDateTime, formatNumber, formatPKRCompact } from "@/lib/format";
import type { Equipment, StockMoveKind } from "@/lib/types";
import { PageHeader } from "@/components/app/page-header";
import { ExportLink } from "@/components/app/export-link";
import { TableSkeleton } from "@/components/app/skeletons";
import { BranchFilter } from "@/components/app/branch-filter";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { StockMoveDialog, TransferDialog, type StockItemOption } from "./stock-dialogs";
import { StockTable, type StockRow } from "./stock-table";

export const metadata: Metadata = { title: "Stock" };

// The title and a skeleton are part of the prefetched shell, so they show the moment a link is
// clicked; the live, per-user (RLS-filtered) data streams in behind Suspense.
export default function StockPage(props: PageProps<"/dashboard/stock">) {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="Stock by Branch" description="Loading…" />
          <TableSkeleton />
        </>
      }
    >
      <StockContent {...props} />
    </Suspense>
  );
}

async function StockContent({ searchParams }: PageProps<"/dashboard/stock">) {
  const profile = await requireProfile();
  const sp = await searchParams;
  const branchId = resolveBranchFilter(profile, sp.branch);
  const supabase = await createClient();

  let lq = supabase.from("stock_levels").select("branch_id, equipment_id, on_hand");
  let mq = supabase
    .from("stock_movements")
    .select("id, branch_id, equipment_id, qty_change, kind, order_id, purchase_order_id, note, created_by, created_at, order:sales_orders(order_no)")
    .order("created_at", { ascending: false })
    .limit(40);
  if (branchId) {
    lq = lq.eq("branch_id", branchId);
    mq = mq.eq("branch_id", branchId);
  }
  const [{ data: levels }, { data: moves }, { data: catalog }, { data: people }] = await Promise.all([
    lq,
    mq,
    supabase.from("equipment_catalog").select("id, type, brand, model, tier, unit_price_pkr, reorder_level, is_active").order("type").order("brand").order("model"),
    supabase.from("profiles").select("id, full_name"),
  ]);

  const branches = branchId ? BRANCHES.filter((b) => b.id === branchId) : BRANCHES;
  const onHand = new Map((levels ?? []).map((l) => [`${l.branch_id}:${l.equipment_id}`, Number(l.on_hand)]));
  const items = (catalog ?? []) as Pick<Equipment, "id" | "type" | "brand" | "model" | "tier" | "unit_price_pkr" | "reorder_level" | "is_active">[];
  const rows: StockRow[] = items
    .map((e) => ({
      id: e.id,
      type: e.type,
      label: `${e.brand} ${e.model}`,
      tier: e.tier,
      price: Number(e.unit_price_pkr),
      reorder: e.reorder_level,
      perBranch: branches.map((b) => onHand.get(`${b.id}:${e.id}`) ?? 0),
      active: e.is_active,
    }))
    // Inactive items only while some stock is left.
    .filter((r) => r.active || r.perBranch.some((n) => n !== 0));

  const value = rows.reduce((s, r) => s + r.price * r.perBranch.reduce((a, n) => a + n, 0), 0);
  const units = rows.reduce((s, r) => s + r.perBranch.reduce((a, n) => a + n, 0), 0);
  const low = rows.filter((r) => r.reorder > 0 && r.perBranch.some((n) => n <= r.reorder)).length;
  const names = new Map((people ?? []).map((p) => [p.id, p.full_name as string]));
  const label = new Map(items.map((e) => [e.id, `${e.brand} ${e.model}`]));
  const options: StockItemOption[] = items.filter((e) => e.is_active).map((e) => ({ id: e.id, type: e.type, label: `${e.brand} ${e.model}` }));
  const canStock = CAN.stock.includes(profile.role);
  const canPurchase = CAN.purchasing.includes(profile.role);
  const isSuperAdmin = profile.role === "super_admin";
  const home = branchId ?? profile.branch_id ?? 1;

  return (
    <>
      <PageHeader
        title="Stock by Branch"
        description={`${branchId ? branchName(branchId) : "All branches"} · on-hand units; dispatching an order takes stock automatically`}
      >
        {isSuperAdmin && <BranchFilter value={typeof sp.branch === "string" ? sp.branch : null} />}
        <ExportLink kind="stock" searchParams={sp} />
        {canStock && (
          <>
            <TransferDialog items={options} isSuperAdmin={isSuperAdmin} defaultBranchId={home} />
            <StockMoveDialog kind="adjustment" items={options} isSuperAdmin={isSuperAdmin} defaultBranchId={home} />
            <StockMoveDialog kind="receipt" items={options} isSuperAdmin={isSuperAdmin} defaultBranchId={home} />
          </>
        )}
      </PageHeader>

      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Units on hand" value={formatNumber(units)} />
        <Stat label="Stock value (catalog prices)" value={formatPKRCompact(value)} />
        <Stat label="Items at or below alert level" value={formatNumber(low)} alert={low > 0} />
      </div>

      <StockTable rows={rows} branches={branches.map((b) => ({ id: b.id, label: b.city }))} />

      <Card>
        <CardHeader>
          <CardTitle>Recent movements</CardTitle>
          <CardDescription>Receipts, sales, transfers and adjustments. The ledger cannot be edited, only corrected with an adjustment.</CardDescription>
        </CardHeader>
        <CardContent>
          {(moves ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">No stock movements yet.</p>
          ) : (
            <ul className="divide-y text-sm">
              {(moves ?? []).map((m) => {
                const order = m.order as unknown as { order_no: string } | null;
                return (
                  <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <div className="min-w-0">
                      <span className={m.qty_change > 0 ? "font-semibold tabular-nums text-green-700" : "font-semibold tabular-nums text-primary"}>
                        {m.qty_change > 0 ? "+" : ""}
                        {m.qty_change}
                      </span>{" "}
                      {label.get(m.equipment_id) ?? "Item"}
                      <span className="text-muted-foreground">
                        {" "}· {labelOf(STOCK_MOVE_KINDS, m.kind as StockMoveKind)}
                        {branchId ? "" : ` · ${branchName(m.branch_id)}`}
                        {m.note && !order && !(m.purchase_order_id && canPurchase) ? ` · ${m.note}` : ""}
                      </span>
                      {m.purchase_order_id && canPurchase && (
                        <>
                          {" · "}
                          <Link href={`/dashboard/purchasing/${m.purchase_order_id}`} className="font-mono text-xs text-primary hover:underline">{m.note ?? "Purchase order"}</Link>
                        </>
                      )}
                      {order && m.order_id && (
                        <>
                          {" · "}
                          <Link href={`/dashboard/orders/${m.order_id}`} className="font-mono text-xs text-primary hover:underline">{order.order_no}</Link>
                        </>
                      )}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {m.created_by ? names.get(m.created_by) ?? "—" : "—"} · {formatDateTime(m.created_at)}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </>
  );
}

function Stat({ label, value, alert }: { label: string; value: string; alert?: boolean }) {
  return (
    <Card>
      <CardContent className="space-y-1">
        <p className="text-sm text-muted-foreground">{label}</p>
        <p className={alert ? "font-heading text-2xl font-bold tabular-nums text-primary" : "font-heading text-2xl font-bold tabular-nums"}>{value}</p>
      </CardContent>
    </Card>
  );
}
