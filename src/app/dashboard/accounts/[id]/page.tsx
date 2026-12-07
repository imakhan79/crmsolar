import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AlertTriangle, ArrowLeft, ReceiptText } from "lucide-react";
import { requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ACCOUNT_KINDS, brandInfo, branchName, CAN, labelOf } from "@/lib/constants";
import { buildStatement, financialYearStart, type StatementPayment } from "@/lib/statement";
import { formatDate, formatNumber, formatPKR } from "@/lib/format";
import { TONE } from "@/lib/tones";
import type { Account, Branch, OrderStatus } from "@/lib/types";
import { PageHeader } from "@/components/app/page-header";
import { HistoryLink } from "@/components/app/history-link";
import { Bone } from "@/components/app/skeletons";
import { BrandBadge, BRAND_ACCENT } from "@/components/app/brand";
import { Logo } from "@/components/app/logo";
import { PrintButton } from "@/components/app/print-button";
import { WhatsAppButton } from "@/components/app/whatsapp-button";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { OrderStatusBadge } from "../../orders/order-status-badge";
import { AccountDialog } from "../account-dialog";

export const metadata: Metadata = { title: "Account" };

export default function AccountPage(props: PageProps<"/dashboard/accounts/[id]">) {
  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <Link href="/dashboard/accounts" className={`${buttonVariants({ variant: "ghost" })} print:hidden`}>
        <ArrowLeft /> All accounts
      </Link>
      <Suspense
        fallback={
          <div className="space-y-4" aria-busy="true" aria-label="Loading account">
            <Bone className="h-24" />
            <Bone className="h-96" />
          </div>
        }
      >
        <AccountContent {...props} />
      </Suspense>
    </div>
  );
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;

async function AccountContent({ params, searchParams }: PageProps<"/dashboard/accounts/[id]">) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const sp = await searchParams;
  const profile = await requireProfile();
  const supabase = await createClient();

  const [{ data }, { data: orderRows }, { data: people }] = await Promise.all([
    supabase.from("accounts").select("*, branch:branches(*)").eq("id", id).maybeSingle(),
    supabase
      .from("sales_orders")
      .select("id, order_no, invoice_no, status, total_pkr, paid_pkr, returned_pkr, created_at, confirmed_at, dispatched_at, delivered_at")
      .eq("account_id", id)
      .order("created_at", { ascending: false }),
    supabase.from("profiles").select("id, full_name"),
  ]);
  if (!data) notFound();
  const a = data as Account & { branch: Branch };
  const orders = orderRows ?? [];
  const counted = orders.filter((o) => !["quotation", "cancelled"].includes(o.status));
  const ids = counted.map((o) => o.id);
  const [{ data: payRows }, { data: retRows }] = ids.length
    ? await Promise.all([
        supabase.from("order_payments").select("id, order_id, receipt_no, amount_pkr, paid_on, method, reference, created_at").in("order_id", ids),
        supabase.from("order_returns").select("id, order_id, qty, credit_pkr, reason, created_at, equipment:equipment_catalog(brand, model)").in("order_id", ids),
      ])
    : [{ data: [] }, { data: [] }];

  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Karachi" });
  // Statement period: defaults to the current financial year (1 July – today).
  const from = typeof sp.from === "string" && ISO.test(sp.from) ? sp.from : financialYearStart(today);
  const to = typeof sp.to === "string" && ISO.test(sp.to) && sp.to >= from ? sp.to : today;
  const st = buildStatement({
    orders: counted,
    payments: (payRows ?? []) as StatementPayment[],
    returns: (retRows ?? []).map((r) => {
      const e = r.equipment as unknown as { brand: string; model: string } | null;
      return { ...r, item: e ? `${e.brand} ${e.model}` : "item" };
    }),
    creditDays: a.credit_days,
    from,
    to,
    today,
  });
  const { lines, opening, closing, balance, overdue, oldestOverdue, lifetime } = st;
  const limit = Number(a.credit_limit_pkr);
  const usedPct = limit > 0 ? Math.round((Math.max(balance, 0) / limit) * 100) : null;
  const owner = a.assigned_to ? (people ?? []).find((p) => p.id === a.assigned_to)?.full_name : null;

  const company = brandInfo(a.brand);
  const accent = BRAND_ACCENT[a.brand];
  const phone = a.brand === "ae_power" ? a.branch.phone ?? company.phone : a.branch.solar_phone ?? company.phone;
  const address = a.brand === "ae_power" ? a.branch.address : a.branch.solar_address ?? a.branch.address;
  const canEdit = CAN.trade.includes(profile.role);

  return (
    <>
      <div className="print:hidden">
        <PageHeader
          title={a.name}
          description={`${labelOf(ACCOUNT_KINDS, a.kind)} · ${branchName(a.branch_id)} branch · ${a.credit_days ? `${a.credit_days} days credit` : "cash (no credit)"}${limit > 0 ? ` · limit ${formatPKR(limit)}` : ""}${owner ? ` · ${owner}` : ""}`}
        >
          <BrandBadge brand={a.brand} />
          {CAN.audit.includes(profile.role) && <HistoryLink id={a.id} />}
          {!a.is_active && <Badge className={TONE.muted}>Inactive</Badge>}
          {a.phone && <WhatsAppButton phone={a.phone} context="account" vars={{ name: a.contact_person ?? a.name, agent: profile.full_name, brand: a.brand }} />}
          <Link href={`/dashboard/orders?account=${a.id}&status=all`} className={buttonVariants({ variant: "outline" })}>
            <ReceiptText /> Orders
          </Link>
          <PrintButton label="Print statement" />
          {canEdit && <AccountDialog account={a} isSuperAdmin={profile.role === "super_admin"} defaultBranchId={a.branch_id} hasOrders={orders.length > 0} />}
        </PageHeader>
      </div>

      {(overdue > 0 || (usedPct != null && usedPct > 100)) && (
        <p role="alert" className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 print:hidden">
          <AlertTriangle className="size-4 shrink-0" />
          <span>
            {overdue > 0 && <>{formatPKR(overdue)} is overdue (oldest due {formatDate(oldestOverdue)}). </>}
            {usedPct != null && usedPct > 100 && <>Balance is over the credit limit ({usedPct}% used).</>}
          </span>
        </p>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 print:hidden">
        <Stat label={balance < 0 ? "Refund due to them" : "Balance owed"} value={formatPKR(Math.abs(balance))} alert={balance > 0} />
        <Stat label="Overdue" value={formatPKR(overdue)} alert={overdue > 0} hint={a.credit_days ? `after ${a.credit_days} days from dispatch` : "due at dispatch"} />
        <Stat
          label="Credit limit used"
          value={usedPct == null ? "No limit" : `${usedPct}%`}
          alert={usedPct != null && usedPct > 100}
          hint={limit > 0 ? `${formatPKR(Math.max(limit - Math.max(balance, 0), 0))} available` : undefined}
        />
        <Stat label="Sales to date" value={formatPKR(lifetime)} hint={`${st.orderCount} order(s), after returns`} />
      </div>

      <Card className="print:hidden">
        <CardHeader>
          <CardTitle>Orders</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Order</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Date</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead className="text-right">Balance</TableHead>
                <TableHead>Due</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {orders.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} className="py-6 text-center text-muted-foreground">No orders yet.</TableCell>
                </TableRow>
              )}
              {orders.map((o) => {
                const d = st.dues.get(o.id);
                return (
                  <TableRow key={o.id}>
                    <TableCell>
                      <Link href={`/dashboard/orders/${o.id}`} className="font-mono text-xs font-medium text-primary hover:underline">{o.order_no}</Link>
                      {o.invoice_no && <div className="font-mono text-[11px] text-muted-foreground">{o.invoice_no}</div>}
                    </TableCell>
                    <TableCell><OrderStatusBadge status={o.status as OrderStatus} /></TableCell>
                    <TableCell className="text-sm">{formatDate(o.confirmed_at ?? o.created_at)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatPKR(o.total_pkr)}</TableCell>
                    <TableCell className="text-right tabular-nums">{d && d.owed !== 0 ? (d.owed < 0 ? `Refund ${formatPKR(-d.owed)}` : formatPKR(d.owed)) : "—"}</TableCell>
                    <TableCell className="text-sm">
                      {d?.due && d.owed > 0 ? (
                        d.overdue ? <Badge className={TONE.danger}>Overdue · {formatDate(d.due)}</Badge> : formatDate(d.due)
                      ) : d && d.owed > 0 ? (
                        <span className="text-muted-foreground">on dispatch</span>
                      ) : (
                        "—"
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <form className="flex flex-wrap items-end gap-2 print:hidden" aria-label="Statement period">
        <label className="grid gap-1 text-sm">
          <span className="text-muted-foreground">Statement from</span>
          <Input type="date" name="from" defaultValue={from} max={today} className="w-40" />
        </label>
        <label className="grid gap-1 text-sm">
          <span className="text-muted-foreground">to</span>
          <Input type="date" name="to" defaultValue={to} max={today} className="w-40" />
        </label>
        <button type="submit" className={buttonVariants({ variant: "outline" })}>Show</button>
        <Link href={`/dashboard/accounts/${a.id}?from=2000-01-01&to=${today}`} className={buttonVariants({ variant: "ghost" })}>All time</Link>
      </form>

      <article className="quotation space-y-6 rounded-xl border bg-white p-8 text-[13px] text-zinc-900 shadow-sm print:rounded-none print:border-0 print:p-0 print:shadow-none">
        <header className={`flex flex-wrap items-start justify-between gap-4 border-b-4 pb-4 ${accent.border}`}>
          <div>
            <Logo brand={a.brand} />
            <p className="mt-2 max-w-xs text-xs text-zinc-600">
              {address}
              <br />
              {phone} · {company.email} · {company.website}
            </p>
          </div>
          <div className="text-right">
            <h1 className={`text-2xl font-bold tracking-tight ${accent.text}`}>STATEMENT OF ACCOUNT</h1>
            <div className="text-xs text-zinc-600">Period: {formatDate(from)} – {formatDate(to)}</div>
            <div className="text-xs text-zinc-600">Issued: {formatDate(today)}</div>
          </div>
        </header>

        <section className="grid gap-4 sm:grid-cols-2">
          <div>
            <h2 className="mb-1 text-xs font-semibold uppercase tracking-wide text-zinc-500">Account</h2>
            <div className="font-semibold">{a.name}</div>
            <div className="text-zinc-600">{labelOf(ACCOUNT_KINDS, a.kind)}{a.ntn ? ` · NTN ${a.ntn}` : ""}</div>
            {a.contact_person && <div>Attn: {a.contact_person}</div>}
            <div>{[a.address, a.city].filter(Boolean).join(", ")}</div>
            <div>{[a.phone, a.email].filter(Boolean).join(" · ")}</div>
          </div>
          <div className="sm:text-right">
            <h2 className="mb-1 text-xs font-semibold uppercase tracking-wide text-zinc-500">Summary</h2>
            <div>Opening balance: <span className="tabular-nums">{formatPKR(opening)}</span></div>
            <div>Charged in period: <span className="tabular-nums">{formatPKR(lines.reduce((s, l) => s + l.debit, 0))}</span></div>
            <div>Received / credited: <span className="tabular-nums">{formatPKR(lines.reduce((s, l) => s + l.credit, 0))}</span></div>
            <div className="font-semibold">Closing balance: <span className="tabular-nums">{formatPKR(closing)}</span></div>
            {overdue > 0 && to === today && <div className="font-semibold text-red-700">Overdue now: {formatPKR(overdue)}</div>}
          </div>
        </section>

        <table className="w-full border-collapse">
          <thead>
            <tr className="bg-zinc-100 text-left text-xs uppercase tracking-wide text-zinc-600">
              <th className="p-2">Date</th>
              <th className="p-2">Document</th>
              <th className="p-2">Details</th>
              <th className="p-2 text-right">Debit</th>
              <th className="p-2 text-right">Credit</th>
              <th className="p-2 text-right">Balance</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b text-zinc-600">
              <td className="p-2">{formatDate(from)}</td>
              <td className="p-2" colSpan={4}>Opening balance</td>
              <td className="p-2 text-right tabular-nums">{formatNumber(opening)}</td>
            </tr>
            {lines.length === 0 && (
              <tr>
                <td colSpan={6} className="p-4 text-center text-zinc-500">No transactions in this period.</td>
              </tr>
            )}
            {lines.map((l, i) => (
              <tr key={`${l.doc}-${i}`} className="border-b align-top">
                <td className="p-2 whitespace-nowrap">{formatDate(l.date)}</td>
                <td className="p-2 font-mono text-xs">
                  {l.href ? <Link href={l.href} className="hover:underline print:no-underline">{l.doc}</Link> : l.doc}
                </td>
                <td className="p-2">{l.text}</td>
                <td className="p-2 text-right tabular-nums">{l.debit ? formatNumber(l.debit) : ""}</td>
                <td className="p-2 text-right tabular-nums">{l.credit ? formatNumber(l.credit) : ""}</td>
                <td className="p-2 text-right tabular-nums">{formatNumber(l.balance)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className={accent.fill}>
              <td colSpan={5} className="p-2 text-right font-semibold">Closing balance (PKR){closing < 0 ? " · in your favour" : ""}</td>
              <td className="p-2 text-right text-base font-bold tabular-nums">{formatNumber(closing)}</td>
            </tr>
          </tfoot>
        </table>
        <p className="text-xs text-zinc-600">
          Please report any difference within 15 days. Payment terms: {a.credit_days ? `${a.credit_days} days from dispatch` : "cash on dispatch"}.
        </p>
      </article>
    </>
  );
}

function Stat({ label, value, alert, hint }: { label: string; value: string; alert?: boolean; hint?: string }) {
  return (
    <Card>
      <CardContent className="space-y-1">
        <p className="text-sm text-muted-foreground">{label}</p>
        <p className={alert ? "font-heading text-2xl font-bold tabular-nums text-primary" : "font-heading text-2xl font-bold tabular-nums"}>{value}</p>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </CardContent>
    </Card>
  );
}
