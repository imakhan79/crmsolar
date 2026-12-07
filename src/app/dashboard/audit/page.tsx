import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { requireProfile, resolveBranchFilter } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { branchName, CAN } from "@/lib/constants";
import { formatDateTime } from "@/lib/format";
import { addDays } from "@/lib/statement";
import { TONE } from "@/lib/tones";
import { PageHeader } from "@/components/app/page-header";
import { TableSkeleton } from "@/components/app/skeletons";
import { BranchFilter } from "@/components/app/branch-filter";
import { NativeSelect } from "@/components/app/native-select";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

export const metadata: Metadata = { title: "Audit log" };

export default function AuditPage(props: PageProps<"/dashboard/audit">) {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="Audit log" description="Loading…" />
          <TableSkeleton />
        </>
      }
    >
      <AuditContent {...props} />
    </Suspense>
  );
}

/** Friendly names for logged tables, and where each record (or its parent) lives. */
const TABLES: Record<string, { label: string; href?: (r: Record<string, unknown>, id: string) => string | null }> = {
  leads: { label: "Lead", href: (_, id) => `/dashboard/leads/${id}` },
  site_surveys: { label: "Site survey", href: (_, id) => `/dashboard/surveys/${id}` },
  proposals: { label: "Quotation", href: (_, id) => `/dashboard/proposals/${id}` },
  projects: { label: "Project", href: (_, id) => `/dashboard/projects/${id}` },
  project_payments: { label: "Project payment", href: (r) => (r.project_id ? `/dashboard/projects/${r.project_id}` : null) },
  equipment_units: { label: "Serial / warranty" },
  tickets: { label: "Ticket", href: () => "/dashboard/support" },
  accounts: { label: "Account", href: (_, id) => `/dashboard/accounts/${id}` },
  sales_orders: { label: "Sales order", href: (_, id) => `/dashboard/orders/${id}` },
  sales_order_items: { label: "Order line", href: (r) => (r.order_id ? `/dashboard/orders/${r.order_id}` : null) },
  order_payments: { label: "Order payment", href: (r) => (r.order_id ? `/dashboard/orders/${r.order_id}` : null) },
  order_returns: { label: "Return", href: (r) => (r.order_id ? `/dashboard/orders/${r.order_id}` : null) },
  suppliers: { label: "Supplier", href: () => "/dashboard/purchasing/suppliers" },
  purchase_orders: { label: "Purchase order", href: (_, id) => `/dashboard/purchasing/${id}` },
  purchase_order_items: { label: "PO line", href: (r) => (r.po_id ? `/dashboard/purchasing/${r.po_id}` : null) },
  amc_contracts: { label: "AMC contract", href: (_, id) => `/dashboard/amc/${id}` },
  amc_visits: { label: "AMC visit", href: (r) => (r.contract_id ? `/dashboard/amc/${r.contract_id}` : null) },
  equipment_catalog: { label: "Catalog item", href: () => "/dashboard/catalog" },
  profiles: { label: "Staff member", href: () => "/dashboard/team" },
  branches: { label: "Branch" },
};
const HIDDEN = new Set(["id", "created_at", "created_by", "branch_id", "brand"]);
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f-]{36}$/;
const PAGE = 100;

/** A logged value, short enough to read in a list. */
function show(v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "boolean") return v ? "yes" : "no";
  if (Array.isArray(v)) return v.length ? `${v.length} item(s)` : "none";
  const s = typeof v === "object" ? JSON.stringify(v) : String(v);
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s)) return formatDateTime(s);
  return s.length > 80 ? `${s.slice(0, 77)}…` : s;
}
const field = (k: string) => k.replace(/_pkr$/, " (PKR)").replace(/_id$/, "").replace(/_/g, " ");

async function AuditContent({ searchParams }: PageProps<"/dashboard/audit">) {
  const profile = await requireProfile();
  if (!CAN.audit.includes(profile.role)) redirect("/dashboard");
  const sp = await searchParams;
  const branchId = resolveBranchFilter(profile, sp.branch);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Karachi" });
  const table = typeof sp.table === "string" && sp.table in TABLES ? sp.table : null;
  const actor = typeof sp.actor === "string" && UUID.test(sp.actor) ? sp.actor : null;
  const row = typeof sp.row === "string" && UUID.test(sp.row) ? sp.row : null;
  const action = typeof sp.action === "string" && ["insert", "update", "delete"].includes(sp.action) ? sp.action : null;
  // A record's history has no date limit; otherwise default to the last 30 days.
  const from = typeof sp.from === "string" && ISO.test(sp.from) ? sp.from : row ? "2000-01-01" : addDays(today, -30);
  const to = typeof sp.to === "string" && ISO.test(sp.to) ? sp.to : today;
  const before = typeof sp.before === "string" && /^\d+$/.test(sp.before) ? Number(sp.before) : null;
  const supabase = await createClient();

  let q = supabase
    .from("audit_log")
    .select("id, at, actor, table_name, row_id, action, branch_id, label, changes")
    .gte("at", new Date(`${from}T00:00:00+05:00`).toISOString())
    .lt("at", new Date(`${addDays(to, 1)}T00:00:00+05:00`).toISOString())
    .order("id", { ascending: false })
    .limit(PAGE);
  if (branchId) q = q.eq("branch_id", branchId);
  if (table) q = q.eq("table_name", table);
  if (actor) q = q.eq("actor", actor);
  if (action) q = q.eq("action", action);
  if (before) q = q.lt("id", before);
  // A record's history includes rows created or deleted under it (payments, lines, visits).
  if (row) q = q.or(["row_id", "changes->>order_id", "changes->>project_id", "changes->>contract_id", "changes->>po_id", "changes->>lead_id"].map((c) => `${c}.eq.${row}`).join(","));
  const [{ data, error }, { data: people }] = await Promise.all([q, supabase.from("profiles").select("id, full_name").order("full_name")]);

  const names = new Map((people ?? []).map((p) => [p.id as string, p.full_name as string]));
  const entries = data ?? [];
  const params = (extra: Record<string, string | null>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ branch: typeof sp.branch === "string" ? sp.branch : null, table, actor, row, action, from: sp.from as string ?? null, to: sp.to as string ?? null, ...extra }))
      if (v) p.set(k, v);
    return `/dashboard/audit${p.size ? `?${p}` : ""}`;
  };

  return (
    <>
      <PageHeader
        title="Audit log"
        description={`${branchId ? branchName(branchId) : "All branches"} · every create, change and delete, with who made it · ${row ? "history of one record" : `${from} to ${to}`}`}
      >
        {profile.role === "super_admin" && <BranchFilter value={typeof sp.branch === "string" ? sp.branch : null} />}
      </PageHeader>

      <form className="flex flex-wrap items-end gap-2" aria-label="Filter the audit log">
        {typeof sp.branch === "string" && <input type="hidden" name="branch" value={sp.branch} />}
        {row && <input type="hidden" name="row" value={row} />}
        <label className="grid gap-1 text-sm">
          <span className="text-muted-foreground">What</span>
          <NativeSelect name="table" defaultValue={table ?? ""} className="w-44">
            <option value="">Everything</option>
            {Object.entries(TABLES)
              .sort((a, b) => a[1].label.localeCompare(b[1].label))
              .map(([k, t]) => (
                <option key={k} value={k}>{t.label}</option>
              ))}
          </NativeSelect>
        </label>
        <label className="grid gap-1 text-sm">
          <span className="text-muted-foreground">Who</span>
          <NativeSelect name="actor" defaultValue={actor ?? ""} className="w-44">
            <option value="">Anyone</option>
            {(people ?? []).map((p) => (
              <option key={p.id} value={p.id}>{p.full_name}</option>
            ))}
          </NativeSelect>
        </label>
        <label className="grid gap-1 text-sm">
          <span className="text-muted-foreground">Action</span>
          <NativeSelect name="action" defaultValue={action ?? ""} className="w-32">
            <option value="">Any</option>
            <option value="insert">Created</option>
            <option value="update">Changed</option>
            <option value="delete">Deleted</option>
          </NativeSelect>
        </label>
        <label className="grid gap-1 text-sm">
          <span className="text-muted-foreground">From</span>
          <Input type="date" name="from" defaultValue={row && !sp.from ? "" : from} max={today} className="w-40" />
        </label>
        <label className="grid gap-1 text-sm">
          <span className="text-muted-foreground">to</span>
          <Input type="date" name="to" defaultValue={to} max={today} className="w-40" />
        </label>
        <button type="submit" className={buttonVariants({ variant: "outline" })}>Show</button>
        {(table || actor || row || action || sp.from || sp.to) && (
          <Link href="/dashboard/audit" className={buttonVariants({ variant: "ghost" })}>Clear</Link>
        )}
      </form>

      {error && <p className="text-sm text-destructive">{error.message}</p>}
      <Card className="divide-y p-0">
        {entries.length === 0 && <p className="p-6 text-center text-sm text-muted-foreground">Nothing recorded for these filters.</p>}
        {entries.map((e) => {
          const t = TABLES[e.table_name] ?? { label: e.table_name };
          const c = (e.changes ?? {}) as Record<string, unknown>;
          const href = e.row_id && t.href ? t.href(c, e.row_id) : null;
          const diff = e.action === "update" ? Object.entries(c as Record<string, [unknown, unknown]>) : [];
          const fields = e.action !== "update" ? Object.entries(c).filter(([k, v]) => !HIDDEN.has(k) && v !== null && v !== "" && !(Array.isArray(v) && !v.length)) : [];
          return (
            <div key={e.id} className="space-y-1.5 p-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <Badge className={e.action === "delete" ? TONE.danger : e.action === "insert" ? TONE.done : TONE.neutral}>
                  {e.action === "insert" ? "Created" : e.action === "delete" ? "Deleted" : "Changed"}
                </Badge>
                <span className="text-muted-foreground">{t.label}</span>
                {href && e.action !== "delete" ? (
                  <Link href={href} className="font-medium hover:text-primary hover:underline">{e.label ?? "open"}</Link>
                ) : (
                  <span className="font-medium">{e.label ?? ""}</span>
                )}
                <span className="ml-auto text-xs text-muted-foreground">
                  {e.actor ? names.get(e.actor) ?? "Former staff" : "System"} · {formatDateTime(e.at)}
                  {!branchId && e.branch_id ? ` · ${branchName(e.branch_id)}` : ""}
                </span>
              </div>
              {diff.length > 0 && (
                <ul className="space-y-0.5 pl-1 text-xs">
                  {diff.map(([k, [o, n]]) => (
                    <li key={k}>
                      <span className="text-muted-foreground">{field(k)}:</span> <span className="line-through decoration-zinc-400">{show(o)}</span> → <b>{show(n)}</b>
                    </li>
                  ))}
                </ul>
              )}
              {fields.length > 0 && (
                <details className="pl-1 text-xs">
                  <summary className="cursor-pointer text-muted-foreground">{fields.length} field(s)</summary>
                  <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
                    {fields.map(([k, v]) => (
                      <div key={k} className="contents">
                        <dt className="text-muted-foreground">{field(k)}</dt>
                        <dd className="min-w-0 break-words">{show(v)}</dd>
                      </div>
                    ))}
                  </dl>
                </details>
              )}
            </div>
          );
        })}
      </Card>
      {entries.length === PAGE && (
        <Link href={params({ before: String(entries[entries.length - 1].id) })} className={buttonVariants({ variant: "outline", className: "self-start" })}>
          Older entries
        </Link>
      )}
      {row && <p className="text-xs text-muted-foreground">Showing one record and the payments, lines or visits under it. Changes made before the audit log was switched on aren&apos;t recorded.</p>}
    </>
  );
}
