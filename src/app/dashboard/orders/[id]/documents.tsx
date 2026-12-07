import Link from "next/link";
import { ACCOUNT_KINDS, brandInfo, labelOf } from "@/lib/constants";
import { amountInWords, formatDate, formatNumber, formatPKR } from "@/lib/format";
import type { Account, Brand, PaymentMethod } from "@/lib/types";
import { PAYMENT_METHODS } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { Logo } from "@/components/app/logo";
import { BRAND_ACCENT } from "@/components/app/brand";

/** What every order document shares: who issues it, who it is for, and the lines. */
export type DocContext = {
  brand: Brand;
  orderNo: string;
  orderId: string;
  address: string | null;
  phone: string;
  account: Account;
  lines: { id: string; label: string; spec: string; qty: number; unit_price_pkr: number }[];
  serials: { label: string; serials: string[] }[];
  subtotal: number;
  discount: number;
  total: number;
  returned: number;
  paid: number;
  notes: string | null;
};

export type DocKind = "order" | "invoice" | "challan" | "receipt";

/** Tabs above the printed document (hidden when printing). */
export function DocTabs({
  orderId,
  current,
  isQuote,
  invoiceNo,
  challanNo,
  receipts,
  paymentId,
}: {
  orderId: string;
  current: DocKind;
  isQuote: boolean;
  invoiceNo: string | null;
  challanNo: string | null;
  receipts: { id: string; receipt_no: string }[];
  paymentId?: string | null;
}) {
  const tab = (href: string, label: string, active: boolean, mono?: boolean) => (
    <Link
      key={href}
      href={href}
      scroll={false}
      className={cn(
        "rounded-md px-3 py-1 text-sm transition-colors",
        mono && "font-mono text-xs",
        active ? "bg-primary font-medium text-primary-foreground" : "text-muted-foreground hover:text-foreground"
      )}
    >
      {label}
    </Link>
  );
  const base = `/dashboard/orders/${orderId}`;
  return (
    <nav aria-label="Documents" className="flex flex-wrap items-center gap-2 print:hidden">
      <span className="text-sm text-muted-foreground">Document:</span>
      <div className="inline-flex flex-wrap rounded-lg border p-0.5">
        {tab(base, isQuote ? "Quotation" : "Sales order", current === "order")}
        {invoiceNo && tab(`${base}?doc=invoice`, "Invoice", current === "invoice")}
        {challanNo && tab(`${base}?doc=challan`, "Delivery challan", current === "challan")}
        {receipts.map((r) => tab(`${base}?doc=receipt&payment=${r.id}`, r.receipt_no, current === "receipt" && paymentId === r.id, true))}
      </div>
      {!invoiceNo && !isQuote && <span className="text-xs text-muted-foreground">Invoice and delivery challan are issued when the order is dispatched.</span>}
    </nav>
  );
}

function Letterhead({ ctx, title, meta }: { ctx: DocContext; title: string; meta: [string, string | null][] }) {
  const company = brandInfo(ctx.brand);
  const accent = BRAND_ACCENT[ctx.brand];
  return (
    <header className={`flex flex-wrap items-start justify-between gap-4 border-b-4 pb-4 ${accent.border}`}>
      <div>
        <Logo brand={ctx.brand} />
        <p className="mt-2 max-w-xs text-xs text-zinc-600">
          {ctx.address}
          <br />
          {ctx.phone} · {company.email} · {company.website}
        </p>
      </div>
      <div className="text-right">
        <h1 className={`text-2xl font-bold tracking-tight ${accent.text}`}>{title}</h1>
        {meta
          .filter(([, v]) => v)
          .map(([k, v], i) =>
            i === 0 ? (
              <div key={k} className="font-mono text-sm">{v}</div>
            ) : (
              <div key={k} className="text-xs text-zinc-600">
                {k}: {v}
              </div>
            )
          )}
      </div>
    </header>
  );
}

function Party({ heading, a }: { heading: string; a: Account }) {
  return (
    <div>
      <h2 className="mb-1 text-xs font-semibold uppercase tracking-wide text-zinc-500">{heading}</h2>
      <div className="font-semibold">{a.name}</div>
      <div className="text-zinc-600">{labelOf(ACCOUNT_KINDS, a.kind)}{a.ntn ? ` · NTN ${a.ntn}` : ""}</div>
      {a.contact_person && <div>Attn: {a.contact_person}</div>}
      <div>{[a.address, a.city].filter(Boolean).join(", ")}</div>
      <div>{[a.phone, a.email].filter(Boolean).join(" · ")}</div>
    </div>
  );
}

function Signatures({ left, right }: { left: string; right: string }) {
  return (
    <footer className="flex items-end justify-between border-t pt-8 text-xs text-zinc-600">
      <div>
        <div className="mb-8">{left}</div>
        <div className="w-48 border-t border-zinc-400 pt-1">Authorised signature</div>
      </div>
      <div>
        <div className="mb-8">{right}</div>
        <div className="w-48 border-t border-zinc-400 pt-1">Signature, name &amp; date</div>
      </div>
    </footer>
  );
}

const ARTICLE =
  "quotation space-y-6 rounded-xl border bg-white p-8 text-[13px] text-zinc-900 shadow-sm print:rounded-none print:border-0 print:p-0 print:shadow-none";

function addDays(iso: string, n: number) {
  const d = new Date(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString();
}

/** Commercial invoice, issued at dispatch: prices as agreed (no sales-tax lines). */
export function InvoiceDoc({ ctx, invoiceNo, dispatchedAt }: { ctx: DocContext; invoiceNo: string; dispatchedAt: string | null }) {
  const company = brandInfo(ctx.brand);
  const accent = BRAND_ACCENT[ctx.brand];
  const net = ctx.total - ctx.returned;
  const balance = net - ctx.paid;
  const due = dispatchedAt ? (ctx.account.credit_days ? formatDate(addDays(dispatchedAt, ctx.account.credit_days)) : "On receipt") : null;
  return (
    <article className={ARTICLE}>
      <Letterhead
        ctx={ctx}
        title="INVOICE"
        meta={[
          ["Invoice", invoiceNo],
          ["Date", formatDate(dispatchedAt)],
          ["Order", ctx.orderNo],
          ["Payment due", due],
        ]}
      />
      <section className="grid gap-4 sm:grid-cols-2">
        <Party heading="Bill to" a={ctx.account} />
        <div>
          <h2 className="mb-1 text-xs font-semibold uppercase tracking-wide text-zinc-500">Payment terms</h2>
          <div>{ctx.account.credit_days ? `Within ${ctx.account.credit_days} days of dispatch` : "Due on receipt"}</div>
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
            {ctx.lines.map((l, i) => (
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
              <td className="p-2 text-right tabular-nums">{formatNumber(ctx.subtotal)}</td>
            </tr>
            {ctx.discount > 0 && (
              <tr>
                <td colSpan={4} className="p-2 text-right">Discount</td>
                <td className="p-2 text-right tabular-nums">− {formatNumber(ctx.discount)}</td>
              </tr>
            )}
            <tr className={accent.fill}>
              <td colSpan={4} className="p-2 text-right font-semibold">Invoice total (PKR)</td>
              <td className="p-2 text-right text-base font-bold tabular-nums">{formatNumber(ctx.total)}</td>
            </tr>
            {ctx.returned > 0 && (
              <tr>
                <td colSpan={4} className="p-2 text-right">Credit for returned goods</td>
                <td className="p-2 text-right tabular-nums">− {formatNumber(ctx.returned)}</td>
              </tr>
            )}
            <tr>
              <td colSpan={4} className="p-2 text-right">Received</td>
              <td className="p-2 text-right tabular-nums">{formatNumber(ctx.paid)}</td>
            </tr>
            <tr>
              <td colSpan={4} className="p-2 text-right font-semibold">{balance < 0 ? "Refund due to buyer" : "Balance due"}</td>
              <td className="p-2 text-right font-semibold tabular-nums">{formatNumber(Math.abs(balance))}</td>
            </tr>
          </tfoot>
        </table>
        <p className="mt-2 text-xs text-zinc-600">Amount in words: {amountInWords(ctx.total)}</p>
      </section>
      {ctx.serials.some((s) => s.serials.length) && (
        <section>
          <h2 className="mb-1 text-sm font-semibold">Serial numbers</h2>
          <ul className="columns-2 gap-6 text-xs">
            {ctx.serials.flatMap((s) => s.serials.map((n) => <li key={n}><span className="font-mono">{n}</span> · {s.label}</li>))}
          </ul>
        </section>
      )}
      {ctx.notes && (
        <section className="rounded-lg border border-dashed p-3 text-sm">
          <b>Notes:</b> {ctx.notes}
        </section>
      )}
      <Signatures left={`For ${company.name}`} right="Received by" />
    </article>
  );
}

/** Goes with the goods: quantities and serials, no prices; signed by whoever receives them. */
export function ChallanDoc({ ctx, challanNo, invoiceNo, dispatchedAt }: { ctx: DocContext; challanNo: string; invoiceNo: string | null; dispatchedAt: string | null }) {
  const company = brandInfo(ctx.brand);
  const units = ctx.lines.reduce((s, l) => s + l.qty, 0);
  return (
    <article className={ARTICLE}>
      <Letterhead
        ctx={ctx}
        title="DELIVERY CHALLAN"
        meta={[
          ["Challan", challanNo],
          ["Dispatched", formatDate(dispatchedAt)],
          ["Order", ctx.orderNo],
          ["Invoice", invoiceNo],
        ]}
      />
      <section className="grid gap-4 sm:grid-cols-2">
        <Party heading="Deliver to" a={ctx.account} />
        <div className="space-y-2 text-sm">
          <h2 className="mb-1 text-xs font-semibold uppercase tracking-wide text-zinc-500">Transport</h2>
          <div className="flex gap-2"><span className="w-28 text-zinc-600">Vehicle no.</span><span className="flex-1 border-b border-dotted border-zinc-400" /></div>
          <div className="flex gap-2"><span className="w-28 text-zinc-600">Driver / courier</span><span className="flex-1 border-b border-dotted border-zinc-400" /></div>
          <div className="flex gap-2"><span className="w-28 text-zinc-600">Bilty / CN no.</span><span className="flex-1 border-b border-dotted border-zinc-400" /></div>
        </div>
      </section>
      <section>
        <table className="w-full border-collapse">
          <thead>
            <tr className="bg-zinc-100 text-left text-xs uppercase tracking-wide text-zinc-600">
              <th className="p-2">#</th>
              <th className="p-2">Item &amp; specification</th>
              <th className="p-2">Serial numbers</th>
              <th className="p-2 text-right">Qty</th>
            </tr>
          </thead>
          <tbody>
            {ctx.lines.map((l, i) => {
              const serials = ctx.serials.find((s) => s.label === l.label)?.serials ?? [];
              return (
                <tr key={l.id} className="border-b align-top">
                  <td className="p-2">{i + 1}</td>
                  <td className="p-2">
                    <div className="font-medium">{l.label}</div>
                    <div className="text-xs text-zinc-600">{l.spec}</div>
                  </td>
                  <td className="p-2 font-mono text-xs">{serials.length ? serials.join(", ") : "—"}</td>
                  <td className="p-2 text-right tabular-nums">{l.qty}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="font-semibold">
              <td colSpan={3} className="p-2 text-right">Total units</td>
              <td className="p-2 text-right tabular-nums">{units}</td>
            </tr>
          </tfoot>
        </table>
      </section>
      <p className="text-xs text-zinc-700">
        Received the above goods in good order and condition. Please check quantities and serial numbers and note any damage before signing.
      </p>
      <Signatures left={`Dispatched by ${company.name}`} right="Received by (customer)" />
    </article>
  );
}

/** One payment: amount (also in words), how it was paid, and what is still owed after it. */
export function ReceiptDoc({
  ctx,
  payment,
  paidBefore,
}: {
  ctx: DocContext;
  payment: { receipt_no: string; amount_pkr: number; paid_on: string; method: PaymentMethod; reference: string | null };
  /** Received on this order before this payment. */
  paidBefore: number;
}) {
  const company = brandInfo(ctx.brand);
  const accent = BRAND_ACCENT[ctx.brand];
  const net = ctx.total - ctx.returned;
  const after = net - paidBefore - Number(payment.amount_pkr);
  const rows: [string, string][] = [
    ["Received from", ctx.account.name],
    ["Amount", formatPKR(payment.amount_pkr)],
    ["In words", amountInWords(payment.amount_pkr)],
    ["Paid by", `${labelOf(PAYMENT_METHODS, payment.method)}${payment.reference ? ` · ${payment.reference}` : ""}`],
    ["Against order", ctx.orderNo],
  ];
  return (
    <article className={ARTICLE}>
      <Letterhead ctx={ctx} title="PAYMENT RECEIPT" meta={[["Receipt", payment.receipt_no], ["Date", formatDate(payment.paid_on)]]} />
      <section>
        <dl className="grid grid-cols-[10rem_1fr] gap-x-4 gap-y-2 text-sm">
          {rows.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-zinc-500">{k}</dt>
              <dd className={k === "Amount" ? `text-lg font-bold ${accent.text}` : "font-medium"}>{v}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section className="max-w-sm rounded-lg border p-3 text-sm">
        <div className="flex justify-between"><span className="text-zinc-600">Order total{ctx.returned > 0 ? " after returns" : ""}</span><span className="tabular-nums">{formatPKR(net)}</span></div>
        <div className="flex justify-between"><span className="text-zinc-600">Received before this</span><span className="tabular-nums">{formatPKR(paidBefore)}</span></div>
        <div className="flex justify-between"><span className="text-zinc-600">This payment</span><span className="tabular-nums">{formatPKR(payment.amount_pkr)}</span></div>
        <div className="mt-1 flex justify-between border-t pt-1 font-semibold"><span>Balance remaining</span><span className="tabular-nums">{formatPKR(Math.max(after, 0))}</span></div>
      </section>
      {payment.method === "cheque" && <p className="text-xs text-zinc-600">Cheque payments are subject to realisation.</p>}
      <Signatures left={`For ${company.name}`} right="Paid by" />
    </article>
  );
}
