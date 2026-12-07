import { NextResponse, type NextRequest } from "next/server";
import { getActor } from "@/lib/actions/_shared";
import { resolveBranchFilter } from "@/lib/auth";
import {
  ACCOUNT_KINDS,
  BRANCHES,
  brandFromCode,
  brandName,
  branchName,
  CONNECTION_TYPES,
  EQUIPMENT_TYPES,
  OPEN_ORDER_STATUSES,
  ORDER_STATUSES,
  TICKET_CATEGORIES,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  labelOf,
  leadStageLabel,
  orderBalance,
} from "@/lib/constants";
import { toCsv } from "@/lib/csv";
import type { OrderStatus } from "@/lib/types";

const KINDS = ["leads", "orders", "stock", "tickets", "accounts"] as const;
type Kind = (typeof KINDS)[number];
const pk = (ts: string | null | undefined) => (ts ? new Date(ts).toLocaleString("en-GB", { timeZone: "Asia/Karachi" }) : "");
const day = (ts: string | null | undefined) => (ts ? new Date(ts).toLocaleDateString("en-CA", { timeZone: "Asia/Karachi" }) : "");

/**
 * CSV download of a list, with the same filters as its page (?branch=, ?brand=, ?status=).
 * Runs as the signed-in user, so row-level security limits it to the branches they can see.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ kind: string }> }) {
  const { kind } = await params;
  if (!KINDS.includes(kind as Kind)) return NextResponse.json({ error: "Unknown export" }, { status: 404 });
  const { supabase, profile } = await getActor();
  if (!profile?.is_active) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const sp = request.nextUrl.searchParams;
  const branchId = resolveBranchFilter(profile, sp.get("branch") ?? undefined);
  const brand = brandFromCode(sp.get("brand") ?? undefined);
  const { data: people } = await supabase.from("profiles").select("id, full_name");
  const name = (id: string | null) => (id ? (people ?? []).find((p) => p.id === id)?.full_name ?? "" : "");

  let header: string[] = [];
  let rows: unknown[][] = [];

  if (kind === "leads") {
    let q = supabase.from("leads").select("*").order("created_at", { ascending: false }).limit(20000);
    if (branchId) q = q.eq("branch_id", branchId);
    if (brand) q = q.eq("brand", brand);
    const { data, error } = await q;
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    header = ["Created", "Customer", "Phone", "Email", "City", "Address", "Company", "Branch", "DISCO", "Reference no.", "Connection", "Monthly bill (PKR)", "Estimated value (PKR)", "Stage", "Source", "Owner", "Lost reason", "Products wanted", "Notes"];
    rows = (data ?? []).map((l) => [
      day(l.created_at), l.customer_name, l.phone, l.email, l.city, l.address, brandName(l.brand), branchName(l.branch_id), l.disco, l.utility_ref,
      labelOf(CONNECTION_TYPES, l.connection_type), l.monthly_bill_pkr, l.estimated_value_pkr, leadStageLabel(l.stage), l.source, name(l.assigned_to),
      l.lost_reason, l.products_interest, l.notes,
    ]);
  }

  if (kind === "orders") {
    let q = supabase.from("sales_orders").select("*, account:accounts(name, city)").order("created_at", { ascending: false }).limit(20000);
    if (branchId) q = q.eq("branch_id", branchId);
    if (brand) q = q.eq("brand", brand);
    const status = sp.get("status");
    if (status === "open" || !status) q = q.in("status", OPEN_ORDER_STATUSES);
    else if (ORDER_STATUSES.some((s) => s.value === status)) q = q.eq("status", status);
    const account = sp.get("account");
    if (account && /^[0-9a-f-]{36}$/.test(account)) q = q.eq("account_id", account);
    const { data, error } = await q;
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    header = ["Order no.", "Invoice no.", "Created", "Confirmed", "Dispatched", "Delivered", "Account", "City", "Company", "Branch", "Status", "Subtotal", "Discount", "Total", "Returned", "Received", "Balance", "Created by"];
    rows = (data ?? []).map((o) => {
      const acc = o.account as { name: string; city: string | null } | null;
      const counts = !["quotation", "cancelled"].includes(o.status);
      return [
        o.order_no, o.invoice_no, day(o.created_at), day(o.confirmed_at), day(o.dispatched_at), day(o.delivered_at), acc?.name, acc?.city,
        brandName(o.brand), branchName(o.branch_id), labelOf(ORDER_STATUSES, o.status as OrderStatus), o.subtotal_pkr, o.discount_pkr, o.total_pkr,
        o.returned_pkr, o.paid_pkr, counts ? orderBalance(o) : "", name(o.created_by),
      ];
    });
  }

  if (kind === "stock") {
    let lq = supabase.from("stock_levels").select("branch_id, equipment_id, on_hand");
    if (branchId) lq = lq.eq("branch_id", branchId);
    const [{ data: levels, error }, { data: catalog }] = await Promise.all([
      lq,
      supabase.from("equipment_catalog").select("id, type, brand, model, unit_price_pkr, reorder_level, is_active").order("type").order("brand").order("model"),
    ]);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    const branches = branchId ? BRANCHES.filter((b) => b.id === branchId) : BRANCHES;
    const onHand = new Map((levels ?? []).map((l) => [`${l.branch_id}:${l.equipment_id}`, Number(l.on_hand)]));
    header = ["Type", "Brand", "Model", ...branches.map((b) => `${b.city} on hand`), "Total on hand", "Alert level", "Catalog price (PKR)", "Value at catalog price (PKR)"];
    rows = (catalog ?? [])
      .map((e) => {
        const per = branches.map((b) => onHand.get(`${b.id}:${e.id}`) ?? 0);
        const total = per.reduce((s, n) => s + n, 0);
        return { e, per, total };
      })
      .filter(({ e, per }) => e.is_active || per.some((n) => n !== 0))
      .map(({ e, per, total }) => [labelOf(EQUIPMENT_TYPES, e.type), e.brand, e.model, ...per, total, e.reorder_level, e.unit_price_pkr, total * Number(e.unit_price_pkr)]);
  }

  if (kind === "tickets") {
    let q = supabase.from("tickets").select("*").order("created_at", { ascending: false }).limit(20000);
    if (branchId) q = q.eq("branch_id", branchId);
    if (brand) q = q.eq("brand", brand);
    const { data, error } = await q;
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    const now = Date.now();
    header = ["Ticket no.", "Opened", "Customer", "Phone", "Company", "Branch", "Category", "Priority", "Status", "Assigned to", "SLA due", "Resolved", "Past SLA", "Description", "Resolution notes"];
    rows = (data ?? []).map((t) => {
      const doneAt = t.resolved_at ? new Date(t.resolved_at).getTime() : now;
      return [
        t.ticket_no, pk(t.created_at), t.customer_name, t.phone, brandName(t.brand), branchName(t.branch_id), labelOf(TICKET_CATEGORIES, t.category),
        labelOf(TICKET_PRIORITIES, t.priority), labelOf(TICKET_STATUSES, t.status), name(t.assigned_to), pk(t.sla_due_at), pk(t.resolved_at),
        doneAt > new Date(t.sla_due_at).getTime() ? "Yes" : "No", t.description, t.resolution_notes,
      ];
    });
  }

  if (kind === "accounts") {
    let aq = supabase.from("accounts").select("*").order("name").limit(20000);
    let oq = supabase.from("sales_orders").select("account_id, status, total_pkr, paid_pkr, returned_pkr").not("status", "in", "(quotation,cancelled)");
    if (branchId) {
      aq = aq.eq("branch_id", branchId);
      oq = oq.eq("branch_id", branchId);
    }
    if (brand) {
      aq = aq.eq("brand", brand);
      oq = oq.eq("brand", brand);
    }
    const [{ data, error }, { data: orders }] = await Promise.all([aq, oq]);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    const owed = new Map<string, number>();
    for (const o of orders ?? []) owed.set(o.account_id, (owed.get(o.account_id) ?? 0) + orderBalance(o));
    header = ["Account", "Type", "Company", "Branch", "Contact", "Phone", "Email", "City", "Address", "NTN", "Credit days", "Credit limit (PKR)", "Balance owed (PKR)", "Owner", "Active"];
    rows = (data ?? []).map((a) => [
      a.name, labelOf(ACCOUNT_KINDS, a.kind), brandName(a.brand), branchName(a.branch_id), a.contact_person, a.phone, a.email, a.city, a.address, a.ntn,
      a.credit_days, a.credit_limit_pkr, owed.get(a.id) ?? 0, name(a.assigned_to), a.is_active ? "Yes" : "No",
    ]);
  }

  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Karachi" });
  const scope = [brand ? brandName(brand).replace(/\s+/g, "-") : null, branchId ? branchName(branchId) : null].filter(Boolean).join("-");
  return new NextResponse(toCsv(header, rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${kind}${scope ? `-${scope}` : ""}-${today}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
