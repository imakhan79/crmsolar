import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { brandInfo, branchName, CAN } from "@/lib/constants";
import { formatDate, formatDateTime, formatNumber, formatPKR } from "@/lib/format";
import type { Branch, Equipment, PoStatus, PurchaseOrder, Supplier } from "@/lib/types";
import { Logo } from "@/components/app/logo";
import { HistoryLink } from "@/components/app/history-link";
import { BRAND_ACCENT } from "@/components/app/brand";
import { Bone } from "@/components/app/skeletons";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PoStatusBadge } from "../po-status-badge";
import { PoActions, ReceiveForm, type ReceivableLine } from "./po-actions";
import { PoDetailsForm, PoLinesEditor, type PoCatalogOption, type PoLineRow } from "./po-editor";

export const metadata: Metadata = { title: "Purchase Order" };

export default function PurchaseOrderPage(props: PageProps<"/dashboard/purchasing/[id]">) {
  return (
    <Suspense fallback={<PoSkeleton />}>
      <PoContent {...props} />
    </Suspense>
  );
}

function BackLink() {
  return (
    <Link href="/dashboard/purchasing" className={buttonVariants({ variant: "ghost" })}>
      <ArrowLeft /> All purchase orders
    </Link>
  );
}

function PoSkeleton() {
  return (
    <div className="mx-auto max-w-4xl space-y-4" aria-busy="true" aria-label="Loading purchase order">
      <BackLink />
      <div className="space-y-6 rounded-xl border bg-card p-8">
        <div className="flex justify-between gap-4 border-b-4 border-primary pb-4">
          <Bone className="h-12 w-40" />
          <Bone className="h-12 w-32" />
        </div>
        <Bone className="h-20" />
        <Bone className="h-56" />
      </div>
    </div>
  );
}

type ItemRow = {
  id: string;
  equipment_id: string;
  qty: number;
  unit_cost_pkr: number;
  received_qty: number;
  equipment: Pick<Equipment, "brand" | "model">;
};

async function PoContent({ params }: PageProps<"/dashboard/purchasing/[id]">) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const profile = await requireProfile();
  if (!CAN.purchasing.includes(profile.role)) redirect("/dashboard");
  const supabase = await createClient();

  const [{ data: po }, { data: itemRows }, { data: moves }, { data: people }] = await Promise.all([
    supabase.from("purchase_orders").select("*, supplier:suppliers(*), branch:branches(*)").eq("id", id).maybeSingle(),
    supabase
      .from("purchase_order_items")
      .select("id, equipment_id, qty, unit_cost_pkr, received_qty, equipment:equipment_catalog(brand, model)")
      .eq("po_id", id)
      .order("created_at"),
    supabase.from("stock_movements").select("id, equipment_id, qty_change, note, created_by, created_at").eq("purchase_order_id", id).order("created_at", { ascending: false }),
    supabase.from("profiles").select("id, full_name"),
  ]);
  if (!po) notFound();

  const p = po as PurchaseOrder & { supplier: Supplier; branch: Branch };
  const status = p.status as PoStatus;
  const isDraft = status === "draft";
  const items = (itemRows ?? []) as unknown as ItemRow[];
  const label = (i: ItemRow) => `${i.equipment.brand} ${i.equipment.model}`;
  const lines: PoLineRow[] = items.map((i) => ({
    id: i.id,
    equipment_id: i.equipment_id,
    label: label(i),
    qty: i.qty,
    unit_cost_pkr: Number(i.unit_cost_pkr),
    received_qty: i.received_qty,
  }));
  const names = new Map((people ?? []).map((x) => [x.id as string, x.full_name as string]));
  const labels = new Map(items.map((i) => [i.equipment_id, label(i)]));

  // Draft editing needs the catalog, the last cost paid per item and the branch's stock.
  let catalog: PoCatalogOption[] = [];
  let suppliers: { id: string; name: string }[] = [];
  if (isDraft) {
    const [{ data: cat }, { data: costs }, { data: stock }, { data: sups }] = await Promise.all([
      supabase.from("equipment_catalog").select("id, type, brand, model").eq("is_active", true).order("type").order("brand").order("model"),
      supabase
        .from("purchase_order_items")
        .select("equipment_id, unit_cost_pkr, created_at, po:purchase_orders!inner(status)")
        .not("po.status", "in", "(draft,cancelled)")
        .order("created_at", { ascending: false })
        .limit(1000),
      supabase.from("stock_levels").select("equipment_id, on_hand").eq("branch_id", p.branch_id),
      supabase.from("suppliers").select("id, name").eq("is_active", true).order("name"),
    ]);
    const lastCost = new Map<string, number>();
    for (const c of costs ?? []) if (!lastCost.has(c.equipment_id)) lastCost.set(c.equipment_id, Number(c.unit_cost_pkr));
    const onHand = new Map((stock ?? []).map((s) => [s.equipment_id, Number(s.on_hand)]));
    catalog = (cat ?? []).map((c) => ({
      id: c.id,
      type: c.type,
      label: `${c.brand} ${c.model}`,
      lastCost: lastCost.get(c.id) ?? null,
      onHand: onHand.get(c.id) ?? 0,
    }));
    suppliers = sups ?? [];
    // Keep the current supplier selectable even if it was deactivated after the draft began.
    if (!suppliers.some((s) => s.id === p.supplier_id)) suppliers = [{ id: p.supplier_id, name: p.supplier.name }, ...suppliers];
  }

  const receivable: ReceivableLine[] = lines.map((l) => ({ id: l.id, label: l.label, qty: l.qty, received_qty: l.received_qty }));
  const anyReceived = lines.some((l) => l.received_qty > 0);
  const total = Number(p.total_pkr);
  const ordered = lines.reduce((s, l) => s + l.qty, 0);
  const received = lines.reduce((s, l) => s + l.received_qty, 0);
  // Purchasing is AE Solar's trading stock: POs go out on AE Solar letterhead.
  const company = brandInfo("ae_solar");
  const accent = BRAND_ACCENT.ae_solar;
  const phone = p.branch.solar_phone ?? company.phone;
  const address = p.branch.solar_address ?? p.branch.address;
  const creator = p.created_by ? names.get(p.created_by) : null;

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <BackLink />
        <HistoryLink id={p.id} />
        <div className="flex flex-wrap items-center gap-2">
          <PoActions id={p.id} status={status} hasLines={lines.length > 0} anyReceived={anyReceived} />
        </div>
      </div>

      {status === "cancelled" && (
        <p className="rounded-lg border bg-muted p-3 text-sm print:hidden">
          Cancelled {formatDate(p.cancelled_at)}{p.close_reason ? `: ${p.close_reason}` : ""}
        </p>
      )}
      {status === "received" && p.close_reason && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 print:hidden">
          Closed short on {formatDate(p.received_at)} with {received} of {ordered} units received: {p.close_reason}
        </p>
      )}

      {isDraft && <PoLinesEditor poId={p.id} lines={lines} catalog={catalog} />}
      {(status === "ordered" || status === "partially_received") && <ReceiveForm poId={p.id} lines={receivable} />}

      <div className="grid gap-4 md:grid-cols-2 print:hidden">
        {status !== "received" && status !== "cancelled" && (
          <Card>
            <CardHeader><CardTitle>Details</CardTitle></CardHeader>
            <CardContent>
              <PoDetailsForm
                id={p.id}
                isDraft={isDraft}
                supplierId={p.supplier_id}
                suppliers={suppliers}
                supplierRef={p.supplier_ref}
                expectedOn={p.expected_on}
                notes={p.notes}
              />
            </CardContent>
          </Card>
        )}
        {(moves ?? []).length > 0 && (
          <Card>
            <CardHeader><CardTitle>Received into {branchName(p.branch_id)} stock</CardTitle></CardHeader>
            <CardContent>
              <ul className="divide-y text-sm">
                {(moves ?? []).map((m) => (
                  <li key={m.id} className="py-1.5">
                    <div>
                      <span className="font-semibold tabular-nums text-green-700">+{m.qty_change}</span> {labels.get(m.equipment_id) ?? "Item"}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {m.note ? `${m.note} · ` : ""}
                      {m.created_by ? `${names.get(m.created_by) ?? "—"} · ` : ""}
                      {formatDateTime(m.created_at)}
                    </div>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        )}
      </div>

      <article className="quotation space-y-6 rounded-xl border bg-white p-8 text-[13px] text-zinc-900 shadow-sm print:rounded-none print:border-0 print:p-0 print:shadow-none">
        <header className={`flex flex-wrap items-start justify-between gap-4 border-b-4 pb-4 ${accent.border}`}>
          <div>
            <Logo brand="ae_solar" />
            <p className="mt-2 max-w-xs text-xs text-zinc-600">
              {address}
              <br />
              {phone} · {company.email} · {company.website}
            </p>
          </div>
          <div className="text-right">
            <h1 className={`text-2xl font-bold tracking-tight ${accent.text}`}>PURCHASE ORDER</h1>
            <div className="font-mono text-sm">{p.po_no}</div>
            <div className="text-xs text-zinc-600">Date: {formatDate(p.ordered_at ?? p.created_at)}</div>
            {p.expected_on && <div className="text-xs text-zinc-600">Deliver by: {formatDate(p.expected_on)}</div>}
            {p.supplier_ref && <div className="text-xs text-zinc-600">Your ref: {p.supplier_ref}</div>}
            <div className="mt-1 flex justify-end print:hidden">
              <PoStatusBadge status={status} />
            </div>
          </div>
        </header>

        <section className="grid gap-4 sm:grid-cols-2">
          <div>
            <h2 className="mb-1 text-xs font-semibold uppercase tracking-wide text-zinc-500">Supplier</h2>
            <div className="font-semibold">{p.supplier.name}</div>
            {p.supplier.ntn && <div className="text-zinc-600">NTN {p.supplier.ntn}</div>}
            {p.supplier.contact_person && <div>Attn: {p.supplier.contact_person}</div>}
            {p.supplier.address && <div>{p.supplier.address}</div>}
            <div>{[p.supplier.phone, p.supplier.email].filter(Boolean).join(" · ")}</div>
          </div>
          <div>
            <h2 className="mb-1 text-xs font-semibold uppercase tracking-wide text-zinc-500">Deliver to</h2>
            <div className="font-semibold">{company.name} · {p.branch.city}</div>
            <div>{address}</div>
            <div>{phone}</div>
            <div className="mt-1 text-zinc-600">Prepared by: {creator ?? "—"}</div>
          </div>
        </section>

        <section>
          <table className="w-full border-collapse">
            <thead>
              <tr className="bg-zinc-100 text-left text-xs uppercase tracking-wide text-zinc-600">
                <th className="p-2">#</th>
                <th className="p-2">Item</th>
                <th className="p-2 text-right">Qty</th>
                {status !== "draft" && <th className="p-2 text-right">Received</th>}
                <th className="p-2 text-right">Unit cost (PKR)</th>
                <th className="p-2 text-right">Amount (PKR)</th>
              </tr>
            </thead>
            <tbody>
              {lines.length === 0 && (
                <tr>
                  <td colSpan={6} className="p-4 text-center text-zinc-500">No items yet.</td>
                </tr>
              )}
              {lines.map((l, i) => (
                <tr key={l.id} className="border-b align-top">
                  <td className="p-2">{i + 1}</td>
                  <td className="p-2 font-medium">{l.label}</td>
                  <td className="p-2 text-right tabular-nums">{l.qty}</td>
                  {status !== "draft" && <td className="p-2 text-right tabular-nums">{l.received_qty}</td>}
                  <td className="p-2 text-right tabular-nums">{formatNumber(l.unit_cost_pkr)}</td>
                  <td className="p-2 text-right tabular-nums">{formatNumber(l.qty * l.unit_cost_pkr)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="font-semibold">
                <td colSpan={status !== "draft" ? 5 : 4} className="p-2 text-right">Total</td>
                <td className="p-2 text-right tabular-nums">{formatPKR(total)}</td>
              </tr>
            </tfoot>
          </table>
        </section>

        {p.notes && (
          <p className="text-zinc-700">
            <b>Notes:</b> {p.notes}
          </p>
        )}
        <footer className="grid grid-cols-2 gap-8 pt-10 text-xs text-zinc-600">
          <div className="border-t pt-1">Authorised by ({company.name})</div>
          <div className="border-t pt-1">Accepted by supplier</div>
        </footer>
      </article>
    </div>
  );
}
