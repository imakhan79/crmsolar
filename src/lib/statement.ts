import { labelOf, orderBalance, PAYMENT_METHODS } from "./constants";
import type { PaymentMethod } from "./types";

/** Orders that count toward what an account owes: confirmed and later, not cancelled. */
export type StatementOrder = {
  id: string;
  order_no: string;
  invoice_no: string | null;
  status: string;
  total_pkr: number;
  paid_pkr: number;
  returned_pkr: number;
  created_at: string;
  confirmed_at: string | null;
  dispatched_at: string | null;
};
export type StatementPayment = { id: string; order_id: string; receipt_no: string; amount_pkr: number; paid_on: string; method: string; reference: string | null };
export type StatementReturn = { id: string; order_id: string; qty: number; credit_pkr: number; reason: string; created_at: string; item: string };

export type StatementEntry = { date: string; sort: number; doc: string; href: string; text: string; debit: number; credit: number };
export type StatementLine = StatementEntry & { balance: number };

/** A timestamp as a Pakistan calendar date (YYYY-MM-DD). */
export const pkDate = (ts: string) => new Date(ts).toLocaleDateString("en-CA", { timeZone: "Asia/Karachi" });

export const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** Start of the Pakistani financial year (1 July) containing `today`. */
export const financialYearStart = (today: string) => `${Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) < 7 ? 1 : 0)}-07-01`;

/**
 * Account ledger and what is owed today. An order is charged from the day it is confirmed
 * (when it starts counting toward the balance); payments and returns credit it. An order is
 * overdue once its credit days have passed since dispatch and it still has a balance.
 */
export function buildStatement({
  orders,
  payments,
  returns,
  creditDays,
  from,
  to,
  today,
}: {
  orders: StatementOrder[];
  payments: StatementPayment[];
  returns: StatementReturn[];
  creditDays: number;
  from: string;
  to: string;
  today: string;
}) {
  const counted = orders.filter((o) => !["quotation", "cancelled"].includes(o.status));
  const byId = new Map(counted.map((o) => [o.id, o]));
  const entries: StatementEntry[] = [
    ...counted.map((o) => ({
      date: pkDate(o.confirmed_at ?? o.dispatched_at ?? o.created_at),
      sort: 0,
      doc: o.invoice_no ?? o.order_no,
      href: `/dashboard/orders/${o.id}${o.invoice_no ? "?doc=invoice" : ""}`,
      text: o.invoice_no ? `Invoice for order ${o.order_no}` : "Sales order (confirmed, not yet dispatched)",
      debit: Number(o.total_pkr),
      credit: 0,
    })),
    ...payments
      .filter((p) => byId.has(p.order_id))
      .map((p) => ({
        date: p.paid_on,
        sort: 1,
        doc: p.receipt_no,
        href: `/dashboard/orders/${p.order_id}?doc=receipt&payment=${p.id}`,
        text: `Payment · ${labelOf(PAYMENT_METHODS, p.method as PaymentMethod)}${p.reference ? ` ${p.reference}` : ""} · ${byId.get(p.order_id)!.order_no}`,
        debit: 0,
        credit: Number(p.amount_pkr),
      })),
    ...returns
      .filter((r) => byId.has(r.order_id))
      .map((r) => ({
        date: pkDate(r.created_at),
        sort: 2,
        doc: byId.get(r.order_id)!.order_no,
        href: `/dashboard/orders/${r.order_id}`,
        text: `Goods returned · ${r.qty} × ${r.item} · ${r.reason}`,
        debit: 0,
        credit: Number(r.credit_pkr),
      })),
  ].sort((x, y) => x.date.localeCompare(y.date) || x.sort - y.sort);

  const opening = entries.filter((e) => e.date < from).reduce((s, e) => s + e.debit - e.credit, 0);
  const lines: StatementLine[] = [];
  let running = opening;
  for (const e of entries.filter((x) => x.date >= from && x.date <= to)) {
    running += e.debit - e.credit;
    lines.push({ ...e, balance: running });
  }

  const dues = counted.map((o) => {
    const owed = orderBalance(o);
    const due = o.dispatched_at ? addDays(pkDate(o.dispatched_at), creditDays) : null;
    return { id: o.id, owed, due, overdue: owed > 0 && !!due && due < today };
  });
  const overdueDues = dues.filter((d) => d.overdue);
  return {
    lines,
    opening,
    closing: running,
    /** What is owed today across all counted orders (negative: a refund is due). */
    balance: counted.reduce((s, o) => s + orderBalance(o), 0),
    overdue: overdueDues.reduce((s, d) => s + d.owed, 0),
    oldestOverdue: overdueDues.map((d) => d.due!).sort()[0] as string | undefined,
    dues: new Map(dues.map((d) => [d.id, d])),
    lifetime: counted.reduce((s, o) => s + Number(o.total_pkr) - Number(o.returned_pkr), 0),
    orderCount: counted.length,
  };
}
