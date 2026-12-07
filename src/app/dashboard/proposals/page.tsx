import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import { requireProfile, resolveBranchFilter } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { brandFromCode, brandName, branchName, CAN } from "@/lib/constants";
import { formatDate, formatNumber, formatPKR } from "@/lib/format";
import { TONE } from "@/lib/tones";
import { PageHeader } from "@/components/app/page-header";
import { TableSkeleton } from "@/components/app/skeletons";
import { BranchFilter } from "@/components/app/branch-filter";
import { BrandFilter } from "@/components/app/brand-filter";
import { BrandBadge } from "@/components/app/brand";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ProposalStatusBadge } from "./status-badge";

export const metadata: Metadata = { title: "Proposals & BOQ" };

// The title and a skeleton are part of the prefetched shell, so they show the moment a link is
// clicked; the live, per-user (RLS-filtered) data streams in behind Suspense.
export default function ProposalsPage(props: PageProps<"/dashboard/proposals">) {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="Smart Sizing & BOQ Proposals" description="Loading…" />
          <TableSkeleton />
        </>
      }
    >
      <ProposalsContent {...props} />
    </Suspense>
  );
}

async function ProposalsContent({ searchParams }: PageProps<"/dashboard/proposals">) {
  const profile = await requireProfile();
  const sp = await searchParams;
  const branchId = resolveBranchFilter(profile, sp.branch);
  const brand = brandFromCode(sp.brand);
  const supabase = await createClient();

  let q = supabase
    .from("proposals")
    .select("id, proposal_no, brand, status, superseded_at, system_kw, total_pkr, payback_years, annual_savings_pkr, created_at, branch_id, lead:leads(customer_name, disco)")
    .order("created_at", { ascending: false });
  if (branchId) q = q.eq("branch_id", branchId);
  if (brand) q = q.eq("brand", brand);
  const { data: proposals } = await q;

  return (
    <>
      <PageHeader
        title="Smart Sizing & BOQ Proposals"
        description={`${brandName(brand)} · ${branchId ? branchName(branchId) : "all branches"} · bill-based sizing, Tier-1 equipment, ROI and print-ready quotations`}
      >
        <BrandFilter />
        {profile.role === "super_admin" && <BranchFilter value={typeof sp.branch === "string" ? sp.branch : null} />}
        {CAN.editProposals.includes(profile.role) && (
          <Link href="/dashboard/proposals/new" className={buttonVariants()}>
            <Plus /> New proposal
          </Link>
        )}
      </PageHeader>
      <Card className="overflow-x-auto p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Quotation #</TableHead>
              <TableHead>Customer</TableHead>
              {!brand && <TableHead>Company</TableHead>}
              {!branchId && <TableHead>Branch</TableHead>}
              <TableHead className="text-right">System</TableHead>
              <TableHead className="text-right">Total</TableHead>
              <TableHead className="text-right">Annual savings</TableHead>
              <TableHead className="text-right">Payback</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Date</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(proposals ?? []).length === 0 && (
              <TableRow>
                <TableCell colSpan={10} className="py-8 text-center text-muted-foreground">No proposals yet.</TableCell>
              </TableRow>
            )}
            {(proposals ?? []).map((p) => {
              const lead = p.lead as unknown as { customer_name: string; disco: string } | null;
              return (
                <TableRow key={p.id} className={p.superseded_at ? "text-muted-foreground" : undefined}>
                  <TableCell>
                    <Link href={`/dashboard/proposals/${p.id}`} className="font-mono text-xs font-medium text-primary hover:underline">
                      {p.proposal_no}
                    </Link>
                  </TableCell>
                  <TableCell>
                    <div className="font-medium">{lead?.customer_name}</div>
                    <div className="text-xs text-muted-foreground">{lead?.disco}</div>
                  </TableCell>
                  {!brand && <TableCell><BrandBadge brand={p.brand} /></TableCell>}
                  {!branchId && <TableCell>{branchName(p.branch_id)}</TableCell>}
                  <TableCell className="text-right tabular-nums">{formatNumber(p.system_kw, 2)} kWp</TableCell>
                  <TableCell className="text-right tabular-nums">{formatPKR(p.total_pkr)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatPKR(p.annual_savings_pkr)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatNumber(p.payback_years, 1)} yrs</TableCell>
                  <TableCell>
                    {p.superseded_at ? <Badge className={TONE.muted}>Superseded</Badge> : <ProposalStatusBadge status={p.status} />}
                  </TableCell>
                  <TableCell className="text-sm">{formatDate(p.created_at)}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Card>
    </>
  );
}
