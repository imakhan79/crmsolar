import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ACCOUNT_KINDS, brandInfo, CAN, EQUIPMENT_TYPES, EXTENDED_WARRANTY_YEARS, labelOf, orderBalance } from "@/lib/constants";
import { formatDate, formatNumber, formatPKR } from "@/lib/format";
import type { Account, Branch, Equipment, OrderStatus, SalesOrder } from "@/lib/types";
import { Logo } from "@/components/app/logo";
import { HistoryLink } from "@/components/app/history-link";
import { BRAND_ACCENT } from "@/components/app/brand";
import { Bone } from "@/components/app/skeletons";
import { WhatsAppButton } from "@/components/app/whatsapp-button";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { OrderStatusBadge, PaymentBadge } from "../order-status-badge";
import { OrderActions } from "./order-actions";
import { PaymentPanel, ReturnsPanel, type PaymentRow, type ReturnableLine, type ReturnRow } from "./order-money";
import { OrderLinesEditor, OrderTermsForm, type CatalogOption, type LineRow } from "./order-lines";
import { OrderSerials, type SerialLine } from "./order-serials";
import { ChallanDoc, DocTabs, InvoiceDoc, ReceiptDoc, type DocContext, type DocKind } from "./documents";

export const metadata: Metadata = { title: "Sales Order" };

// The back link and a document skeleton are part of the prefetched shell, so they show the moment
// a link is clicked; the order itself (RLS-filtered) streams in behind Suspense.
export default function OrderPage(props: PageProps<"/dashboard/orders/[id]">) {
  return (
    <Suspense fallback={<OrderSkeleton />}>
      <OrderContent {...props} />
    </Suspense>
  );
}

function BackLink() {
  return (
    <Link href="/dashboard/orders" className={buttonVariants({ variant: "ghost" })}>
      <ArrowLeft /> All orders
    </Link>
  );
}

function OrderSkeleton() {
  return (
    <div className="mx-auto max-w-4xl space-y-4" aria-busy="true" aria-label="Loading order">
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
  unit_price_pkr: number;
  line_total_pkr: number;
  equipment: Pick<Equipment, "type" | "brand" | "model" | "rated_w" | "capacity_kw" | "capacity_kwh" | "is_hybrid" | "warranty_years" | "tier">;
};

const spec = (e: ItemRow["equipment"]) => {
  const type = labelOf(EQUIPMENT_TYPES, e.type);
  const rating =
    e.type === "panel"
      ? `${e.rated_w} Wp`
      : e.type === "battery"
        ? `${Number(e.capacity_kwh)} kWh`
        : e.capacity_kw
          ? `${Number(e.capacity_kw)} kW${e.is_hybrid ? " hybrid" : ""}`
          : null;
  return [type, rating, e.tier, `${e.warranty_years}-yr warranty`].filter(Boolean).join(" · ");
};

async function OrderContent({ params, searchParams }: PageProps<"/dashboard/orders/[id]">) {
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const profile = await requireProfile();
  const supabase = await createClient();

  const [{ data: order }, { data: itemRows }, { data: unitRows }, { data: paymentRows }, { data: returnRows }] = await Promise.all([
    supabase.from("sales_orders").select("*, account:accounts(*), branch:branches(*)").eq("id", id).maybeSingle(),
    supabase
      .from("sales_order_items")
      .select("id, equipment_id, qty, unit_price_pkr, line_total_pkr, equipment:equipment_catalog(type, brand, model, rated_w, capacity_kw, capacity_kwh, is_hybrid, warranty_years, tier)")
      .eq("order_id", id)
      .order("created_at"),
    supabase
      .from("equipment_units")
      .select("id, equipment_id, serial_no, warranty_expires_on, warranty_extended")
      .eq("sales_order_id", id)
      .order("serial_no"),
    supabase
      .from("order_payments")
      .select("id, receipt_no, amount_pkr, paid_on, method, reference, created_by, created_at")
      .eq("order_id", id)
      .order("paid_on")
      .order("created_at"),
    supabase
      .from("order_returns")
      .select("id, equipment_id, qty, credit_pkr, reason, created_at")
      .eq("order_id", id)
      .order("created_at"),
  ]);
  if (!order) notFound();

  const o = order as SalesOrder & { account: Account; branch: Branch };
  const items = (itemRows ?? []) as unknown as ItemRow[];
  const status = o.status as OrderStatus;
  const canEdit = CAN.trade.includes(profile.role);
  const editable = canEdit && status === "quotation";

  const [{ data: stockRows }, { data: catalogRows }, { data: peopleRows }] = await Promise.all([
    supabase.from("stock_levels").select("equipment_id, on_hand").eq("branch_id", o.branch_id),
    editable
      ? supabase.from("equipment_catalog").select("id, type, brand, model, unit_price_pkr").eq("is_active", true).order("type").order("brand").order("model")
      : Promise.resolve({ data: [] as { id: string; type: Equipment["type"]; brand: string; model: string; unit_price_pkr: number }[] }),
    supabase.from("profiles").select("id, full_name"),
  ]);
  const people = new Map((peopleRows ?? []).map((p) => [p.id as string, p.full_name as string]));
  const creator = o.created_by ? people.get(o.created_by) : null;
  const stock = Object.fromEntries((stockRows ?? []).map((s) => [s.equipment_id, Number(s.on_hand)])) as Record<string, number>;
  const shortStock = items.filter((i) => (stock[i.equipment_id] ?? 0) < i.qty).map((i) => `${i.equipment.brand} ${i.equipment.model}`);

  const company = brandInfo(o.brand);
  const accent = BRAND_ACCENT[o.brand];
  // Branch lines belong to AE Power; AE Solar documents use the branch's AE Solar contact, else the company's.
  const phone = o.brand === "ae_power" ? o.branch.phone ?? company.phone : o.branch.solar_phone ?? company.phone;
  const address = o.brand === "ae_power" ? o.branch.address : o.branch.solar_address ?? o.branch.address;
  const total = Number(o.total_pkr);
  const paid = Number(o.paid_pkr);
  const returned = Number(o.returned_pkr);
  const balance = orderBalance(o);
  const payments: PaymentRow[] = (paymentRows ?? []).map((p) => ({
    id: p.id,
    receipt_no: p.receipt_no,
    amount_pkr: Number(p.amount_pkr),
    paid_on: p.paid_on,
    method: p.method,
    reference: p.reference,
    by: p.created_by ? people.get(p.created_by) ?? null : null,
  }));
  const labels = new Map(items.map((i) => [i.equipment_id, `${i.equipment.brand} ${i.equipment.model}`]));
  const returns: ReturnRow[] = (returnRows ?? []).map((r) => ({
    id: r.id,
    label: labels.get(r.equipment_id) ?? "Item",
    qty: r.qty,
    credit_pkr: Number(r.credit_pkr),
    reason: r.reason,
    created_at: r.created_at,
  }));
  const returnable: ReturnableLine[] = items.map((i) => ({
    equipment_id: i.equipment_id,
    label: labels.get(i.equipment_id)!,
    sold: i.qty,
    returned: (returnRows ?? []).filter((r) => r.equipment_id === i.equipment_id).reduce((s, r) => s + r.qty, 0),
  }));
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Karachi" });
  const isQuote = status === "quotation" || status === "cancelled";
  const lines: LineRow[] = items.map((i) => ({
    id: i.id,
    equipment_id: i.equipment_id,
    label: `${i.equipment.brand} ${i.equipment.model}`,
    spec: spec(i.equipment),
    qty: i.qty,
    unit_price_pkr: Number(i.unit_price_pkr),
  }));
  const serialLines: SerialLine[] = items.map((i) => ({
    equipment_id: i.equipment_id,
    label: `${i.equipment.brand} ${i.equipment.model}`,
    qty: i.qty,
    warrantyYears: i.equipment.warranty_years,
    units: (unitRows ?? []).filter((u) => u.equipment_id === i.equipment_id),
  }));
  const catalog: CatalogOption[] = (catalogRows ?? []).map((c) => ({
    id: c.id,
    type: c.type,
    label: `${c.brand} ${c.model}`,
    price: Number(c.unit_price_pkr),
  }));

  // Which document to show and print: the quotation / sales order, or the paperwork issued later.
  const requested = (["invoice", "challan", "receipt"] as const).find((d) => d === sp.doc);
  const receiptId = typeof sp.payment === "string" ? sp.payment : null;
  const receiptPayment = requested === "receipt" ? payments.find((p) => p.id === receiptId) : undefined;
  const doc: DocKind =
    requested === "invoice" && o.invoice_no ? "invoice"
    : requested === "challan" && o.challan_no ? "challan"
    : receiptPayment ? "receipt"
    : "order";
  const ctx: DocContext = {
    brand: o.brand,
    orderNo: o.order_no,
    orderId: o.id,
    address,
    phone,
    account: o.account,
    lines,
    serials: serialLines.map((l) => ({ label: l.label, serials: l.units.map((u) => u.serial_no) })),
    subtotal: Number(o.subtotal_pkr),
    discount: Number(o.discount_pkr),
    total,
    returned,
    paid,
    notes: o.notes,
  };
  const paidBefore = receiptPayment ? payments.slice(0, payments.indexOf(receiptPayment)).reduce((s, p) => s + Number(p.amount_pkr), 0) : 0;

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <div className="flex flex-wrap items-center gap-1">
          <BackLink />
          {CAN.audit.includes(profile.role) && <HistoryLink id={o.id} />}
          <Link href={`/dashboard/accounts/${o.account.id}`} className={buttonVariants({ variant: "ghost" })}>
            {o.account.name}
          </Link>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {o.account.phone && (
            <WhatsAppButton
              phone={o.account.phone}
              context="order"
              vars={{
                name: o.account.contact_person ?? o.account.name,
                agent: profile.full_name,
                brand: o.brand,
                orderNo: o.order_no,
                total: formatPKR(total),
                balance: formatPKR(Math.max(balance, 0)),
                validUntil: formatDate(o.valid_until),
              }}
            />
          )}
          <OrderActions
            id={o.id}
            status={status}
            canEdit={canEdit}
            canDelete={profile.role === "super_admin" || profile.role === "branch_manager"}
            shortStock={status === "confirmed" ? shortStock : []}
          />
        </div>
      </div>

      {status === "confirmed" && shortStock.length > 0 && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 print:hidden">
          Not enough stock at this branch to dispatch: {shortStock.join(", ")}.{" "}
          <Link href="/dashboard/stock" className="font-medium underline">Receive or transfer stock</Link> first.
        </p>
      )}
      {status === "cancelled" && (
        <p className="rounded-lg border bg-muted p-3 text-sm print:hidden">
          Cancelled {formatDate(o.cancelled_at)}{o.cancel_reason ? `: ${o.cancel_reason}` : ""}
        </p>
      )}

      {editable && <OrderLinesEditor orderId={o.id} lines={lines} catalog={catalog} stock={stock} />}

      {(editable || !isQuote) && (
        <div className="grid gap-4 md:grid-cols-2 print:hidden">
          {editable && (
            <Card>
              <CardHeader><CardTitle>Terms</CardTitle></CardHeader>
              <CardContent>
                <OrderTermsForm id={o.id} discount={Number(o.discount_pkr)} validUntil={o.valid_until} notes={o.notes} />
              </CardContent>
            </Card>
          )}
          {!isQuote && (
            <PaymentPanel
              orderId={o.id}
              total={total}
              returned={returned}
              payments={payments}
              canEdit={canEdit}
              canDelete={profile.role === "super_admin" || profile.role === "branch_manager"}
              today={today}
            />
          )}
          {(status === "dispatched" || status === "delivered") && (
            <ReturnsPanel orderId={o.id} lines={returnable} returns={returns} canEdit={canEdit} />
          )}
        </div>
      )}

      {(status === "dispatched" || status === "delivered") && items.length > 0 && (
        <OrderSerials orderId={o.id} lines={serialLines} canEdit={canEdit} />
      )}

      <DocTabs
        orderId={o.id}
        current={doc}
        isQuote={isQuote}
        invoiceNo={o.invoice_no}
        challanNo={o.challan_no}
        receipts={payments.map((p) => ({ id: p.id, receipt_no: p.receipt_no }))}
        paymentId={receiptPayment?.id}
      />

      {doc === "invoice" && <InvoiceDoc ctx={ctx} invoiceNo={o.invoice_no!} dispatchedAt={o.dispatched_at} />}
      {doc === "challan" && <ChallanDoc ctx={ctx} challanNo={o.challan_no!} invoiceNo={o.invoice_no} dispatchedAt={o.dispatched_at} />}
      {doc === "receipt" && receiptPayment && <ReceiptDoc ctx={ctx} payment={receiptPayment} paidBefore={paidBefore} />}

      {doc === "order" && (
      <article className="quotation space-y-6 rounded-xl border bg-white p-8 text-[13px] text-zinc-900 shadow-sm print:rounded-none print:border-0 print:p-0 print:shadow-none">
        <header className={`flex flex-wrap items-start justify-between gap-4 border-b-4 pb-4 ${accent.border}`}>
          <div>
            <Logo brand={o.brand} />
            <p className="mt-2 max-w-xs text-xs text-zinc-600">
              {address}
              <br />
              {phone} · {company.email} · {company.website}
            </p>
          </div>
          <div className="text-right">
            <h1 className={`text-2xl font-bold tracking-tight ${accent.text}`}>{isQuote ? "QUOTATION" : "SALES ORDER"}</h1>
            <div className="font-mono text-sm">{o.order_no}</div>
            <div className="text-xs text-zinc-600">Date: {formatDate(o.confirmed_at ?? o.created_at)}</div>
            {isQuote && <div className="text-xs text-zinc-600">Valid until: {formatDate(o.valid_until)}</div>}
            {o.dispatched_at && <div className="text-xs text-zinc-600">Dispatched: {formatDate(o.dispatched_at)}</div>}
            <div className="mt-1 flex justify-end gap-1 print:hidden">
              <OrderStatusBadge status={status} />
              {!isQuote && <PaymentBadge total={total - returned} paid={paid} />}
            </div>
          </div>
        </header>

        <section className="grid gap-4 sm:grid-cols-2">
          <div>
            <h2 className="mb-1 text-xs font-semibold uppercase tracking-wide text-zinc-500">Bill to</h2>
            <div className="font-semibold">{o.account.name}</div>
            <div className="text-zinc-600">{labelOf(ACCOUNT_KINDS, o.account.kind)}{o.account.ntn ? ` · NTN ${o.account.ntn}` : ""}</div>
            {o.account.contact_person && <div>Attn: {o.account.contact_person}</div>}
            <div>{[o.account.address, o.account.city].filter(Boolean).join(", ")}</div>
            <div>{[o.account.phone, o.account.email].filter(Boolean).join(" · ")}</div>
          </div>
          <div>
            <h2 className="mb-1 text-xs font-semibold uppercase tracking-wide text-zinc-500">Terms</h2>
            <div>Payment: {o.account.credit_days ? `within ${o.account.credit_days} days of dispatch` : "100% advance before dispatch"}</div>
            <div>Prepared by: {creator ?? "—"}</div>
          </div>
        </section>

        <section>
          <table className="w-full border-collapse">
            <thead>
              <tr className="bg-zinc-100 text-left text-xs uppercase tracking-wide text-zinc-600">
                <th className="p-2">#</th>
                <th className="p-2">Item &amp; specification</th>
                <th className="p-2 text-right">Qty</th>
                <th className="p-2 text-right">Unit (PKR)</th>
                <th className="p-2 text-right">Amount (PKR)</th>
              </tr>
            </thead>
            <tbody>
              {lines.length === 0 && (
                <tr>
                  <td colSpan={5} className="p-4 text-center text-zinc-500">No items yet.</td>
                </tr>
              )}
              {lines.map((l, i) => (
                <tr key={l.id} className="border-b align-top">
                  <td className="p-2">{i + 1}</td>
                  <td className="p-2">
                    <div className="font-medium">{l.label}</div>
                    <div className="text-xs text-zinc-600">{l.spec}</div>
                  </td>
                  <td className="p-2 text-right tabular-nums">{l.qty}</td>
                  <td className="p-2 text-right tabular-nums">{formatNumber(l.unit_price_pkr)}</td>
                  <td className="p-2 text-right tabular-nums">{formatNumber(l.qty * l.unit_price_pkr)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="text-sm">
              <tr>
                <td colSpan={4} className="p-2 text-right">Subtotal</td>
                <td className="p-2 text-right tabular-nums">{formatNumber(o.subtotal_pkr)}</td>
              </tr>
              {Number(o.discount_pkr) > 0 && (
                <tr>
                  <td colSpan={4} className="p-2 text-right">Discount</td>
                  <td className="p-2 text-right tabular-nums">− {formatNumber(o.discount_pkr)}</td>
                </tr>
              )}
              <tr className={accent.fill}>
                <td colSpan={4} className="p-2 text-right font-semibold">Total (PKR)</td>
                <td className="p-2 text-right text-base font-bold tabular-nums">{formatNumber(total)}</td>
              </tr>
              {!isQuote && returned > 0 && (
                <tr>
                  <td colSpan={4} className="p-2 text-right">Returned goods</td>
                  <td className="p-2 text-right tabular-nums">− {formatNumber(returned)}</td>
                </tr>
              )}
              {!isQuote && (paid > 0 || returned > 0) && (
                <>
                  <tr>
                    <td colSpan={4} className="p-2 text-right">Received</td>
                    <td className="p-2 text-right tabular-nums">{formatNumber(paid)}</td>
                  </tr>
                  <tr>
                    <td colSpan={4} className="p-2 text-right font-semibold">{balance < 0 ? "Refund due to buyer" : "Balance due"}</td>
                    <td className="p-2 text-right font-semibold tabular-nums">{formatNumber(Math.abs(balance))}</td>
                  </tr>
                </>
              )}
            </tfoot>
          </table>
        </section>

        {serialLines.some((l) => l.units.length) && (
          <section>
            <h2 className="mb-1 text-sm font-semibold">Serial numbers</h2>
            <ul className="columns-2 gap-6 text-xs">
              {serialLines.flatMap((l) => l.units.map((u) => (
                <li key={u.id}><span className="font-mono">{u.serial_no}</span> · {l.label} · warranty to {formatDate(u.warranty_expires_on)}</li>
              )))}
            </ul>
          </section>
        )}

        <section>
          <h2 className="mb-1 text-sm font-semibold">Terms &amp; conditions</h2>
          <ol className="list-decimal space-y-0.5 pl-4 text-xs text-zinc-700">
            <li>{o.account.credit_days ? `Payment within ${o.account.credit_days} days of dispatch.` : "100% advance payment before dispatch."}</li>
            <li>Manufacturer warranty as stated per item, from the dispatch date. Huawei inverters can be extended to {EXTENDED_WARRANTY_YEARS} years.</li>
            <li>Register every inverter on FusionSolar for monitoring and warranty support.</li>
            <li>Goods remain the property of {company.name} until paid in full.</li>
            {isQuote && <li>Prices valid until {formatDate(o.valid_until)}; subject to stock availability and exchange-rate variation.</li>}
          </ol>
        </section>

        {o.notes && (
          <section className="rounded-lg border border-dashed p-3 text-sm">
            <b>Notes:</b> {o.notes}
          </section>
        )}

        <footer className="flex items-end justify-between border-t pt-8 text-xs text-zinc-600">
          <div>
            <div className="mb-8">For {company.name}</div>
            <div className="w-48 border-t border-zinc-400 pt-1">Authorised signature</div>
          </div>
          <div>
            <div className="mb-8">Received by</div>
            <div className="w-48 border-t border-zinc-400 pt-1">Signature &amp; date</div>
          </div>
        </footer>
      </article>
      )}
    </div>
  );
}
