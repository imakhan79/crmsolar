import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { requireProfile, resolveBranchFilter } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { BRANCHES, BRANDS, brandFromCode, brandName, branchName, CAN, orderBalance, ROLE_LABELS } from "@/lib/constants";
import { formatNumber, formatPKR } from "@/lib/format";
import { addDays, financialYearStart, pkDate } from "@/lib/statement";
import type { AppRole, Brand } from "@/lib/types";
import { PageHeader } from "@/components/app/page-header";
import { TableSkeleton } from "@/components/app/skeletons";
import { BranchFilter } from "@/components/app/branch-filter";
import { BrandFilter } from "@/components/app/brand-filter";
import { PrintButton } from "@/components/app/print-button";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata: Metadata = { title: "Reports" };

export default function ReportsPage(props: PageProps<"/dashboard/reports">) {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="Reports" description="Loading…" />
          <TableSkeleton />
        </>
      }
    >
      <ReportsContent {...props} />
    </Suspense>
  );
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const AGE_BUCKETS = ["Not yet due", "1–30 days", "31–60 days", "61–90 days", "Over 90 days"] as const;
const bucketOf = (daysLate: number) => (daysLate <= 0 ? 0 : daysLate <= 30 ? 1 : daysLate <= 60 ? 2 : daysLate <= 90 ? 3 : 4);
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

async function ReportsContent({ searchParams }: PageProps<"/dashboard/reports">) {
  const profile = await requireProfile();
  if (!CAN.reports.includes(profile.role)) redirect("/dashboard");
  const sp = await searchParams;
  const branchId = resolveBranchFilter(profile, sp.branch);
  const brand = brandFromCode(sp.brand);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Karachi" });
  const from = typeof sp.from === "string" && ISO.test(sp.from) ? sp.from : financialYearStart(today);
  const to = typeof sp.to === "string" && ISO.test(sp.to) && sp.to >= from ? sp.to : today;
  // Timestamps are compared in Pakistan time: the period runs from midnight PKT on `from` to the end of `to`.
  const fromTs = new Date(`${from}T00:00:00+05:00`).toISOString();
  const toTs = new Date(`${addDays(to, 1)}T00:00:00+05:00`).toISOString();
  const supabase = await createClient();

  let pq = supabase.from("projects").select("id, project_no, customer_name, brand, branch_id, created_at, start_date, contract_value_pkr, paid_pkr, system_kw, proposal:proposals(created_by)");
  let oq = supabase
    .from("sales_orders")
    .select("id, order_no, brand, branch_id, account_id, status, total_pkr, paid_pkr, returned_pkr, confirmed_at, dispatched_at, created_by")
    .not("status", "in", "(quotation,cancelled)");
  // Order payments carry no company of their own: filtered by their order's company below.
  let opq = supabase.from("order_payments").select("amount_pkr, paid_on, created_by, order:sales_orders!inner(brand)").gte("paid_on", from).lte("paid_on", to);
  let ppq = supabase.from("project_payments").select("amount_pkr, paid_on, created_by, brand").gte("paid_on", from).lte("paid_on", to);
  let lq = supabase.from("leads").select("assigned_to, created_at").gte("created_at", fromTs).lt("created_at", toTs);
  let aq = supabase.from("accounts").select("id, name, credit_days");
  let sq = supabase.from("stock_levels").select("branch_id, equipment_id, on_hand");
  if (branchId) {
    pq = pq.eq("branch_id", branchId);
    oq = oq.eq("branch_id", branchId);
    opq = opq.eq("branch_id", branchId);
    ppq = ppq.eq("branch_id", branchId);
    lq = lq.eq("branch_id", branchId);
    aq = aq.eq("branch_id", branchId);
    sq = sq.eq("branch_id", branchId);
  }
  if (brand) {
    pq = pq.eq("brand", brand);
    oq = oq.eq("brand", brand);
    ppq = ppq.eq("brand", brand);
    lq = lq.eq("brand", brand);
    aq = aq.eq("brand", brand);
  }
  const [projects, orders, orderPays, projectPays, leads, accounts, levels, catalog, costs, people] = await Promise.all([
    pq,
    oq,
    opq,
    ppq,
    lq,
    aq,
    sq,
    supabase.from("equipment_catalog").select("id, brand, model, unit_price_pkr"),
    // Last cost paid per item, from placed purchase orders (managers can read these).
    supabase
      .from("purchase_order_items")
      .select("equipment_id, unit_cost_pkr, created_at, po:purchase_orders!inner(status)")
      .not("po.status", "in", "(draft,cancelled)")
      .order("created_at", { ascending: false })
      .limit(2000),
    supabase.from("profiles").select("id, full_name, role, branch_id"),
  ]);
  const ordersBrandFiltered = (orderPays.data ?? []).filter((p) => !brand || (p.order as unknown as { brand: Brand }).brand === brand);

  // ---- 1. Monthly sales by company -------------------------------------------------------
  const months: string[] = [];
  for (let m = from.slice(0, 7); m <= to.slice(0, 7); ) {
    months.push(m);
    const [y, mm] = m.split("-").map(Number);
    m = mm === 12 ? `${y + 1}-01` : `${y}-${String(mm + 1).padStart(2, "0")}`;
  }
  const brands = brand ? BRANDS.filter((b) => b.id === brand) : BRANDS;
  const sales = new Map<string, number>(); // `${month}:${brand}`
  const add = (key: string, v: number) => sales.set(key, (sales.get(key) ?? 0) + v);
  for (const p of projects.data ?? []) {
    const d = pkDate(p.created_at);
    if (d >= from && d <= to) add(`${d.slice(0, 7)}:${p.brand}`, Number(p.contract_value_pkr));
  }
  for (const o of orders.data ?? []) {
    if (!o.confirmed_at) continue;
    const d = pkDate(o.confirmed_at);
    if (d >= from && d <= to) add(`${d.slice(0, 7)}:${o.brand}`, Number(o.total_pkr) - Number(o.returned_pkr));
  }
  const collected = new Map<string, number>();
  for (const p of [...ordersBrandFiltered, ...(projectPays.data ?? [])]) collected.set(p.paid_on.slice(0, 7), (collected.get(p.paid_on.slice(0, 7)) ?? 0) + Number(p.amount_pkr));
  const monthRows = months.map((m) => ({
    month: m,
    byBrand: brands.map((b) => sales.get(`${m}:${b.id}`) ?? 0),
    collected: collected.get(m) ?? 0,
  }));
  const brandTotals = brands.map((_, i) => monthRows.reduce((s, r) => s + r.byBrand[i], 0));
  const collectedTotal = monthRows.reduce((s, r) => s + r.collected, 0);

  // ---- 2. By person ------------------------------------------------------------------------
  type PersonRow = { leads: number; installs: number; installValue: number; orders: number; orderValue: number; collected: number };
  const perPerson = new Map<string, PersonRow>();
  const row = (id: string | null | undefined) => {
    const key = id ?? "—";
    if (!perPerson.has(key)) perPerson.set(key, { leads: 0, installs: 0, installValue: 0, orders: 0, orderValue: 0, collected: 0 });
    return perPerson.get(key)!;
  };
  for (const l of leads.data ?? []) row(l.assigned_to).leads++;
  for (const p of projects.data ?? []) {
    const d = pkDate(p.created_at);
    if (d < from || d > to) continue;
    const r = row((p.proposal as unknown as { created_by: string | null } | null)?.created_by);
    r.installs++;
    r.installValue += Number(p.contract_value_pkr);
  }
  for (const o of orders.data ?? []) {
    if (!o.confirmed_at) continue;
    const d = pkDate(o.confirmed_at);
    if (d < from || d > to) continue;
    const r = row(o.created_by);
    r.orders++;
    r.orderValue += Number(o.total_pkr) - Number(o.returned_pkr);
  }
  for (const p of [...ordersBrandFiltered, ...(projectPays.data ?? [])]) row(p.created_by).collected += Number(p.amount_pkr);
  const person = new Map((people.data ?? []).map((p) => [p.id as string, p]));
  const personRows = [...perPerson.entries()]
    .map(([id, r]) => ({ id, name: person.get(id)?.full_name ?? "Unassigned / former staff", role: person.get(id)?.role as AppRole | undefined, ...r }))
    .sort((a, b) => b.installValue + b.orderValue - (a.installValue + a.orderValue) || b.collected - a.collected);

  // ---- 3. Receivables ageing (today) -------------------------------------------------------
  const creditDays = new Map((accounts.data ?? []).map((a) => [a.id as string, { days: a.credit_days as number, name: a.name as string }]));
  const tradeAge = AGE_BUCKETS.map(() => 0);
  let notDispatched = 0;
  const debtors = new Map<string, { name: string; href: string; owed: number; late: number }>();
  for (const o of orders.data ?? []) {
    const owed = orderBalance(o);
    if (owed <= 0) continue;
    const acc = creditDays.get(o.account_id);
    if (!o.dispatched_at) {
      notDispatched += owed;
    } else {
      const due = addDays(pkDate(o.dispatched_at), acc?.days ?? 0);
      const late = daysBetween(due, today);
      tradeAge[bucketOf(late)] += owed;
      const d = debtors.get(o.account_id) ?? { name: acc?.name ?? "Account", href: `/dashboard/accounts/${o.account_id}`, owed: 0, late: 0 };
      d.owed += owed;
      d.late = Math.max(d.late, late);
      debtors.set(o.account_id, d);
    }
  }
  // Installations have no credit terms: aged from the project start date.
  const projectAge = [0, 0, 0, 0];
  for (const p of projects.data ?? []) {
    const owed = Number(p.contract_value_pkr) - Number(p.paid_pkr);
    if (owed <= 0) continue;
    const age = daysBetween(p.start_date, today);
    projectAge[age <= 30 ? 0 : age <= 60 ? 1 : age <= 90 ? 2 : 3] += owed;
    debtors.set(`p:${p.id}`, { name: `${p.customer_name} (${p.project_no})`, href: `/dashboard/projects/${p.id}`, owed, late: -1 });
  }
  const topDebtors = [...debtors.values()].sort((a, b) => b.owed - a.owed).slice(0, 10);
  const tradeTotal = tradeAge.reduce((s, n) => s + n, 0) + notDispatched;
  const projectTotal = projectAge.reduce((s, n) => s + n, 0);

  // ---- 4. Stock valuation ------------------------------------------------------------------
  const lastCost = new Map<string, number>();
  for (const c of costs.data ?? []) if (!lastCost.has(c.equipment_id)) lastCost.set(c.equipment_id, Number(c.unit_cost_pkr));
  const item = new Map((catalog.data ?? []).map((e) => [e.id as string, e]));
  const stockBranches = branchId ? BRANCHES.filter((b) => b.id === branchId) : BRANCHES;
  const stockRows = stockBranches.map((b) => {
    let units = 0;
    let atList = 0;
    let atCost = 0;
    let uncosted = 0;
    for (const l of (levels.data ?? []).filter((x) => x.branch_id === b.id)) {
      const n = Number(l.on_hand);
      if (n <= 0) continue;
      const e = item.get(l.equipment_id);
      units += n;
      atList += n * Number(e?.unit_price_pkr ?? 0);
      const cost = lastCost.get(l.equipment_id);
      if (cost == null) uncosted += n;
      atCost += n * (cost ?? Number(e?.unit_price_pkr ?? 0));
    }
    return { branch: b.city, units, atList, atCost, uncosted };
  });
  const stockTotal = stockRows.reduce((s, r) => ({ units: s.units + r.units, atList: s.atList + r.atList, atCost: s.atCost + r.atCost, uncosted: s.uncosted + r.uncosted }), { units: 0, atList: 0, atCost: 0, uncosted: 0 });

  const monthLabel = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });

  return (
    <>
      <PageHeader
        title="Reports"
        description={`${brandName(brand)} · ${branchId ? branchName(branchId) : "all branches"} · ${monthLabel(from.slice(0, 7))} – ${monthLabel(to.slice(0, 7))}`}
      >
        <BrandFilter />
        {profile.role === "super_admin" && <BranchFilter value={typeof sp.branch === "string" ? sp.branch : null} />}
        <PrintButton />
      </PageHeader>

      <form className="flex flex-wrap items-end gap-2 print:hidden" aria-label="Report period">
        {typeof sp.branch === "string" && <input type="hidden" name="branch" value={sp.branch} />}
        {typeof sp.brand === "string" && <input type="hidden" name="brand" value={sp.brand} />}
        <label className="grid gap-1 text-sm">
          <span className="text-muted-foreground">From</span>
          <Input type="date" name="from" defaultValue={from} max={today} className="w-40" />
        </label>
        <label className="grid gap-1 text-sm">
          <span className="text-muted-foreground">to</span>
          <Input type="date" name="to" defaultValue={to} max={today} className="w-40" />
        </label>
        <button type="submit" className={buttonVariants({ variant: "outline" })}>Show</button>
      </form>

      <Card>
        <CardHeader>
          <CardTitle>Sales by month</CardTitle>
          <CardDescription>
            Installations at their agreed contract value, in the month the quotation was accepted; trade orders at their total after returns, in the month
            confirmed. Collected is every payment received in the month.
          </CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Month</TableHead>
                {brands.map((b) => <TableHead key={b.id} className="text-right">{b.name}</TableHead>)}
                {brands.length > 1 && <TableHead className="text-right">Total</TableHead>}
                <TableHead className="text-right">Collected</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {monthRows.map((r) => (
                <TableRow key={r.month}>
                  <TableCell>{monthLabel(r.month)}</TableCell>
                  {r.byBrand.map((v, i) => <TableCell key={i} className="text-right tabular-nums">{v ? formatPKR(v) : "—"}</TableCell>)}
                  {brands.length > 1 && <TableCell className="text-right font-medium tabular-nums">{formatPKR(r.byBrand.reduce((s, v) => s + v, 0))}</TableCell>}
                  <TableCell className="text-right tabular-nums">{r.collected ? formatPKR(r.collected) : "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableCell>Total</TableCell>
                {brandTotals.map((v, i) => <TableCell key={i} className="text-right tabular-nums">{formatPKR(v)}</TableCell>)}
                {brands.length > 1 && <TableCell className="text-right tabular-nums">{formatPKR(brandTotals.reduce((s, v) => s + v, 0))}</TableCell>}
                <TableCell className="text-right tabular-nums">{formatPKR(collectedTotal)}</TableCell>
              </TableRow>
            </TableFooter>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>By person</CardTitle>
          <CardDescription>
            New leads they own (created in the period); installations won from quotations they prepared; trade orders they opened, confirmed in the period;
            payments they recorded.
          </CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Person</TableHead>
                <TableHead className="text-right">New leads</TableHead>
                <TableHead className="text-right">Installations won</TableHead>
                <TableHead className="text-right">Trade orders</TableHead>
                <TableHead className="text-right">Payments recorded</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {personRows.length === 0 && (
                <TableRow>
                  <TableCell colSpan={5} className="py-6 text-center text-muted-foreground">No activity in this period.</TableCell>
                </TableRow>
              )}
              {personRows.map((p) => (
                <TableRow key={p.id}>
                  <TableCell>
                    <div className="font-medium">{p.name}</div>
                    {p.role && <div className="text-xs text-muted-foreground">{ROLE_LABELS[p.role]}</div>}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{p.leads || "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{p.installs ? <>{formatPKR(p.installValue)} <span className="text-xs text-muted-foreground">({p.installs})</span></> : "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{p.orders ? <>{formatPKR(p.orderValue)} <span className="text-xs text-muted-foreground">({p.orders})</span></> : "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{p.collected ? formatPKR(p.collected) : "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Receivables ageing (today)</CardTitle>
            <CardDescription>Trade orders by days past due (account credit days from dispatch). Installations by days since the project started.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <div>
              <div className="mb-1 font-medium">Trade orders · {formatPKR(tradeTotal)}</div>
              <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
                <dt className="text-muted-foreground">Confirmed, not dispatched</dt>
                <dd className="text-right tabular-nums">{formatPKR(notDispatched)}</dd>
                {AGE_BUCKETS.map((b, i) => (
                  <div key={b} className="contents">
                    <dt className={i >= 3 && tradeAge[i] > 0 ? "font-medium text-primary" : "text-muted-foreground"}>{i === 0 ? b : `${b} overdue`}</dt>
                    <dd className={i >= 3 && tradeAge[i] > 0 ? "text-right font-semibold tabular-nums text-primary" : "text-right tabular-nums"}>{formatPKR(tradeAge[i])}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <div>
              <div className="mb-1 font-medium">Installations · {formatPKR(projectTotal)}</div>
              <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
                {["Started 0–30 days ago", "31–60 days", "61–90 days", "Over 90 days"].map((b, i) => (
                  <div key={b} className="contents">
                    <dt className={i === 3 && projectAge[i] > 0 ? "font-medium text-primary" : "text-muted-foreground"}>{b}</dt>
                    <dd className={i === 3 && projectAge[i] > 0 ? "text-right font-semibold tabular-nums text-primary" : "text-right tabular-nums"}>{formatPKR(projectAge[i])}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Largest balances</CardTitle>
            <CardDescription>Top 10 accounts and installations by amount owed today.</CardDescription>
          </CardHeader>
          <CardContent>
            {topDebtors.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing owed.</p>
            ) : (
              <ul className="divide-y text-sm">
                {topDebtors.map((d) => (
                  <li key={d.href} className="flex justify-between gap-2 py-1.5">
                    <Link href={d.href} className="truncate hover:text-primary hover:underline">{d.name}</Link>
                    <span className="shrink-0 tabular-nums">
                      {formatPKR(d.owed)}
                      {d.late > 0 && <span className="ml-1 text-xs text-primary">{d.late}d late</span>}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Stock valuation (today)</CardTitle>
          <CardDescription>
            At cost uses the last price paid on a purchase order; items never bought on a PO are valued at their catalog price
            {stockTotal.uncosted ? ` (${formatNumber(stockTotal.uncosted)} units)` : ""}.
          </CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Branch</TableHead>
                <TableHead className="text-right">Units</TableHead>
                <TableHead className="text-right">At cost</TableHead>
                <TableHead className="text-right">At catalog price</TableHead>
                <TableHead className="text-right">Margin in stock</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {stockRows.map((r) => (
                <TableRow key={r.branch}>
                  <TableCell>{r.branch}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatNumber(r.units)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatPKR(r.atCost)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatPKR(r.atList)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatPKR(r.atList - r.atCost)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
            {stockRows.length > 1 && (
              <TableFooter>
                <TableRow>
                  <TableCell>Total</TableCell>
                  <TableCell className="text-right tabular-nums">{formatNumber(stockTotal.units)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatPKR(stockTotal.atCost)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatPKR(stockTotal.atList)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatPKR(stockTotal.atList - stockTotal.atCost)}</TableCell>
                </TableRow>
              </TableFooter>
            )}
          </Table>
        </CardContent>
      </Card>
    </>
  );
}
