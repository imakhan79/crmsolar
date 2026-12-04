import type { Metadata } from "next";
import { Suspense } from "react";
import { ShieldAlert, ShieldCheck, ShieldX } from "lucide-react";
import { requireProfile, resolveBranchFilter } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { brandFromCode, brandName, branchName, CAN } from "@/lib/constants";
import { daysUntil, formatDate, nowMs } from "@/lib/format";
import type { EquipmentType } from "@/lib/types";
import { PageHeader } from "@/components/app/page-header";
import { TableSkeleton } from "@/components/app/skeletons";
import { BranchFilter } from "@/components/app/branch-filter";
import { BrandFilter } from "@/components/app/brand-filter";
import { BrandBadge } from "@/components/app/brand";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { WarrantySearch } from "./warranty-search";
import { RegisterEquipmentDialog } from "./register-dialog";
import { TONE } from "@/lib/tones";

export const metadata: Metadata = { title: "Warranty Vault" };

// The title and a skeleton are part of the prefetched shell, so they show the moment a link is
// clicked; the live, per-user (RLS-filtered) data streams in behind Suspense.
export default function WarrantyPage(props: PageProps<"/dashboard/warranty">) {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="Equipment Serial & Warranty Vault" description="Loading…" />
          <TableSkeleton />
        </>
      }
    >
      <WarrantyContent {...props} />
    </Suspense>
  );
}

const TYPE_LABEL: Record<EquipmentType, string> = { panel: "Panel", inverter: "Inverter", battery: "Battery" };

async function WarrantyContent({ searchParams }: PageProps<"/dashboard/warranty">) {
  const profile = await requireProfile();
  const sp = await searchParams;
  const branchId = resolveBranchFilter(profile, sp.branch);
  const brand = brandFromCode(sp.brand);
  const query = typeof sp.q === "string" ? sp.q.trim().slice(0, 64) : "";
  const type = typeof sp.type === "string" && ["panel", "inverter", "battery"].includes(sp.type) ? (sp.type as EquipmentType) : null;
  const status = typeof sp.status === "string" ? sp.status : "";
  const supabase = await createClient();

  let q = supabase
    .from("equipment_units")
    .select(
      "id, brand, serial_no, batch_no, installed_on, warranty_expires_on, branch_id, equipment:equipment_catalog!inner(type, brand, model, warranty_years), project:projects(project_no, customer_name)"
    )
    .order("warranty_expires_on", { ascending: true })
    .limit(500);
  if (branchId) q = q.eq("branch_id", branchId);
  if (brand) q = q.eq("brand", brand);
  if (type) q = q.eq("equipment.type", type);
  const today = new Date().toISOString().slice(0, 10);
  const soon = new Date(nowMs() + 180 * 86_400_000).toISOString().slice(0, 10);
  if (status === "expired") q = q.lt("warranty_expires_on", today);
  if (status === "expiring") q = q.gte("warranty_expires_on", today).lte("warranty_expires_on", soon);

  if (query) {
    const safe = query.replace(/[%,()]/g, " ");
    let pq = supabase.from("projects").select("id").or(`customer_name.ilike.%${safe}%,project_no.ilike.%${safe}%`).limit(200);
    if (branchId) pq = pq.eq("branch_id", branchId);
    const { data: matchProjects } = await pq;
    const ids = (matchProjects ?? []).map((p) => p.id);
    const clauses = [`serial_no.ilike.%${safe}%`, `batch_no.ilike.%${safe}%`];
    if (ids.length) clauses.push(`project_id.in.(${ids.join(",")})`);
    q = q.or(clauses.join(","));
  }

  let pq2 = supabase.from("projects").select("id, project_no, customer_name").order("created_at", { ascending: false });
  if (branchId) pq2 = pq2.eq("branch_id", branchId);
  if (brand) pq2 = pq2.eq("brand", brand);

  const [{ data: units }, { data: projects }, { data: catalog }] = await Promise.all([
    q,
    pq2,
    supabase.from("equipment_catalog").select("id, type, brand, model, warranty_years").eq("is_active", true).order("type"),
  ]);

  const now = nowMs();

  return (
    <>
      <PageHeader
        title="Equipment Serial & Warranty Vault"
        description={`${brandName(brand)} · ${branchId ? branchName(branchId) : "all branches"} · serial registry for panel batches, inverters and batteries`}
      >
        <BrandFilter />
        {profile.role === "super_admin" && <BranchFilter value={typeof sp.branch === "string" ? sp.branch : null} />}
        {CAN.editWarranty.includes(profile.role) && (
          <RegisterEquipmentDialog
            projects={(projects ?? []).map((p) => ({ id: p.id, label: `${p.project_no} · ${p.customer_name}` }))}
            catalog={(catalog ?? []).map((c) => ({ id: c.id, label: `${c.brand} ${c.model} (${c.warranty_years}-yr)`, type: c.type }))}
          />
        )}
      </PageHeader>

      <WarrantySearch query={query} type={type ?? ""} status={status} />

      <Card className="overflow-x-auto p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Serial no.</TableHead>
              <TableHead>Equipment</TableHead>
              <TableHead>Batch</TableHead>
              <TableHead>Customer / project</TableHead>
              {!brand && <TableHead>Company</TableHead>}
              {!branchId && <TableHead>Branch</TableHead>}
              <TableHead>Installed</TableHead>
              <TableHead>Warranty expires</TableHead>
              <TableHead className="text-right">Countdown</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(units ?? []).length === 0 && (
              <TableRow>
                <TableCell colSpan={9} className="py-8 text-center text-muted-foreground">No serials match.</TableCell>
              </TableRow>
            )}
            {(units ?? []).map((u) => {
              const e = u.equipment as unknown as { type: EquipmentType; brand: string; model: string };
              const pr = u.project as unknown as { project_no: string; customer_name: string } | null;
              const days = daysUntil(u.warranty_expires_on, now);
              return (
                <TableRow key={u.id}>
                  <TableCell className="font-mono text-xs font-medium">{u.serial_no}</TableCell>
                  <TableCell>
                    <div className="text-sm">{e.brand} {e.model}</div>
                    <div className="text-xs text-muted-foreground">{TYPE_LABEL[e.type]}</div>
                  </TableCell>
                  <TableCell className="font-mono text-xs">{u.batch_no ?? "—"}</TableCell>
                  <TableCell>
                    <div className="text-sm">{pr?.customer_name}</div>
                    <div className="font-mono text-xs text-muted-foreground">{pr?.project_no}</div>
                  </TableCell>
                  {!brand && <TableCell><BrandBadge brand={u.brand} /></TableCell>}
                  {!branchId && <TableCell>{branchName(u.branch_id)}</TableCell>}
                  <TableCell className="text-sm">{formatDate(u.installed_on)}</TableCell>
                  <TableCell className="text-sm">{formatDate(u.warranty_expires_on)}</TableCell>
                  <TableCell className="text-right"><Countdown days={days} /></TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Card>
      {(units ?? []).length === 500 && <p className="text-xs text-muted-foreground">Showing first 500 results. Refine your search.</p>}
    </>
  );
}

function Countdown({ days }: { days: number }) {
  if (days < 0)
    return (
      <Badge className={TONE.danger}><ShieldX className="size-3" /> Expired {Math.abs(days)}d ago</Badge>
    );
  const years = Math.floor(days / 365);
  const months = Math.floor((days % 365) / 30);
  const label = years > 0 ? `${years}y ${months}m left` : `${days}d left`;
  if (days <= 180) return <Badge className={TONE.warn}><ShieldAlert className="size-3" /> {label}</Badge>;
  return <Badge className={TONE.neutral}><ShieldCheck className="size-3" /> {label}</Badge>;
}
