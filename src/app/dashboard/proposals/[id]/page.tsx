import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { brandInfo, CAN } from "@/lib/constants";
import { SIZING_DEFAULTS } from "@/lib/solar";
import { formatDate, formatNumber, formatPKR } from "@/lib/format";
import type { Branch, Equipment, Proposal } from "@/lib/types";
import { Logo } from "@/components/app/logo";
import { BRAND_ACCENT } from "@/components/app/brand";
import { buttonVariants } from "@/components/ui/button";
import { ProposalStatusBadge } from "../status-badge";
import { ProposalActions } from "./proposal-actions";
import { WhatsAppButton } from "@/components/app/whatsapp-button";
import { Bone } from "@/components/app/skeletons";

export const metadata: Metadata = { title: "Quotation" };

// The back link and a quotation skeleton are part of the prefetched shell, so they show the moment
// a link is clicked; the proposal itself (RLS-filtered) streams in behind Suspense.
export default function ProposalPage(props: PageProps<"/dashboard/proposals/[id]">) {
  return (
    <Suspense fallback={<QuotationSkeleton />}>
      <ProposalContent {...props} />
    </Suspense>
  );
}

function QuotationSkeleton() {
  return (
    <div className="mx-auto max-w-4xl space-y-4" aria-busy="true" aria-label="Loading quotation">
      <Link href="/dashboard/proposals" className={buttonVariants({ variant: "ghost" })}>
        <ArrowLeft /> All proposals
      </Link>
      <div className="space-y-6 rounded-xl border bg-card p-8">
        <div className="flex justify-between gap-4 border-b-4 border-primary pb-4">
          <Bone className="h-12 w-40" />
          <Bone className="h-12 w-32" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Bone className="h-20" />
          <Bone className="h-20" />
        </div>
        <Bone className="h-16" />
        <Bone className="h-56" />
      </div>
    </div>
  );
}

async function ProposalContent({ params }: PageProps<"/dashboard/proposals/[id]">) {
  const { id } = await params;
  const profile = await requireProfile();
  const supabase = await createClient();

  const { data } = await supabase
    .from("proposals")
    .select("*, lead:leads(customer_name, phone, email, address, city, disco, utility_ref, connection_type), branch:branches(*)")
    .eq("id", id)
    .maybeSingle();
  if (!data) notFound();

  const p = data as Proposal & {
    lead: { customer_name: string; phone: string; email: string | null; address: string | null; city: string | null; disco: string; utility_ref: string | null; connection_type: string } | null;
    branch: Branch;
  };

  const ids = [p.panel_id, p.inverter_id, p.battery_id].filter(Boolean) as string[];
  const [{ data: items }, { data: newer }, { data: older }] = await Promise.all([
    supabase.from("equipment_catalog").select("*").in("id", ids),
    supabase.from("proposals").select("id, proposal_no").eq("revision_of", p.id).maybeSingle(),
    p.revision_of
      ? supabase.from("proposals").select("id, proposal_no").eq("id", p.revision_of).maybeSingle()
      : Promise.resolve({ data: null as { id: string; proposal_no: string } | null }),
  ]);
  const eq = new Map(((items ?? []) as Equipment[]).map((e) => [e.id, e]));
  const panel = p.panel_id ? eq.get(p.panel_id) : undefined;
  const inverter = p.inverter_id ? eq.get(p.inverter_id) : undefined;
  const battery = p.battery_id ? eq.get(p.battery_id) : undefined;

  const boq = [
    panel && {
      item: `${panel.brand} ${panel.model}`,
      spec: `${panel.rated_w} Wp N-type mono module · ${panel.warranty_years}-yr product warranty`,
      qty: p.panel_qty,
      unit: Number(panel.unit_price_pkr),
    },
    inverter && {
      item: `${inverter.brand} ${inverter.model}`,
      spec: `${inverter.capacity_kw} kW ${inverter.is_hybrid ? "hybrid" : "on-grid"} inverter · ${inverter.warranty_years}-yr warranty`,
      qty: p.inverter_qty,
      unit: Number(inverter.unit_price_pkr),
    },
    battery && p.battery_qty > 0 && {
      item: `${battery.brand} ${battery.model}`,
      spec: `${battery.capacity_kwh} kWh LiFePO₄ · ${battery.warranty_years}-yr warranty`,
      qty: p.battery_qty,
      unit: Number(battery.unit_price_pkr),
    },
    { item: "Mounting structure", spec: "Hot-dip galvanised steel / aluminium rails, wind-load rated", qty: 1, unit: Number(p.structure_cost_pkr) },
    { item: "Balance of system", spec: "DC/AC cables, DC & AC breakers, SPDs, MC4, conduits, earthing", qty: 1, unit: Number(p.bos_cost_pkr) },
    { item: "Installation & commissioning", spec: "Civil works, mounting, wiring, testing, monitoring setup", qty: 1, unit: Number(p.installation_cost_pkr) },
    Number(p.net_metering_cost_pkr) > 0 && {
      item: "Net metering facilitation",
      spec: `${p.lead?.disco} application, demand notice & bi-directional green meter`,
      qty: 1,
      unit: Number(p.net_metering_cost_pkr),
    },
  ].filter(Boolean) as { item: string; spec: string; qty: number; unit: number }[];

  const monthlySavings = Number(p.annual_savings_pkr) / 12;
  // Printed under the lead's company. Branch phone lines belong to AE Power, so AE Solar uses its own.
  const company = brandInfo(p.brand);
  const accent = BRAND_ACCENT[p.brand];
  const phone = p.brand === "ae_power" ? p.branch.phone ?? company.phone : p.branch.solar_phone ?? company.phone;

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Link href="/dashboard/proposals" className={buttonVariants({ variant: "ghost" })}>
          <ArrowLeft /> All proposals
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          {p.lead?.phone && (
            <WhatsAppButton
              phone={p.lead.phone}
              context="quotation"
              leadId={CAN.followUps.includes(profile.role) ? p.lead_id : undefined}
              vars={{
                name: p.lead.customer_name,
                brand: p.brand,
                agent: profile.full_name,
                proposalNo: p.proposal_no,
                systemKw: formatNumber(p.system_kw, 2),
                total: formatPKR(p.total_pkr),
                savings: formatPKR(p.annual_savings_pkr),
                payback: formatNumber(p.payback_years, 1),
              }}
            />
          )}
          <ProposalActions id={p.id} status={p.status} canEdit={CAN.editProposals.includes(profile.role)} superseded={!!p.superseded_at} />
        </div>
      </div>

      {p.superseded_at && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 print:hidden">
          Superseded on {formatDate(p.superseded_at)}
          {newer ? (
            <>
              {" "}by{" "}
              <Link href={`/dashboard/proposals/${newer.id}`} className="font-mono font-medium underline">{newer.proposal_no}</Link>
            </>
          ) : null}
          . This version can no longer be accepted.
        </p>
      )}
      <p className="text-sm text-muted-foreground print:hidden">
        Lead:{" "}
        <Link href={`/dashboard/leads/${p.lead_id}`} className="text-primary hover:underline">{p.lead?.customer_name ?? "view"}</Link>
        {older && (
          <>
            {" · "}Revision {p.revision} of{" "}
            <Link href={`/dashboard/proposals/${older.id}`} className="font-mono text-primary hover:underline">{older.proposal_no}</Link>
          </>
        )}
      </p>

      <article className="quotation space-y-6 rounded-xl border bg-white p-8 text-[13px] text-zinc-900 shadow-sm print:rounded-none print:border-0 print:p-0 print:shadow-none">
        <header className={`flex flex-wrap items-start justify-between gap-4 border-b-4 pb-4 ${accent.border}`}>
          <div>
            <Logo brand={p.brand} />
            <p className="mt-2 max-w-xs text-xs text-zinc-600">
              {p.brand === "ae_power" ? p.branch.address : p.branch.solar_address ?? p.branch.address}
              <br />
              {phone} · {company.email} · {company.website}
            </p>
          </div>
          <div className="text-right">
            <h1 className={`text-2xl font-bold tracking-tight ${accent.text}`}>QUOTATION</h1>
            <div className="font-mono text-sm">{p.proposal_no}</div>
            <div className="text-xs text-zinc-600">Date: {formatDate(p.created_at)}</div>
            <div className="text-xs text-zinc-600">Valid until: {formatDate(p.valid_until)}</div>
            <div className="mt-1 print:hidden"><ProposalStatusBadge status={p.status} /></div>
          </div>
        </header>

        <section className="grid gap-4 sm:grid-cols-2">
          <div>
            <h2 className="mb-1 text-xs font-semibold uppercase tracking-wide text-zinc-500">Prepared for</h2>
            <div className="font-semibold">{p.lead?.customer_name}</div>
            <div>{p.lead?.address}</div>
            <div>{p.lead?.phone}{p.lead?.email ? ` · ${p.lead.email}` : ""}</div>
          </div>
          <div>
            <h2 className="mb-1 text-xs font-semibold uppercase tracking-wide text-zinc-500">Connection</h2>
            <div>DISCO: <span className="font-medium">{p.lead?.disco}</span></div>
            <div>Reference no.: <span className="font-mono">{p.lead?.utility_ref ?? "—"}</span></div>
            <div className="capitalize">Category: {p.lead?.connection_type}</div>
            <div>Avg. consumption: {formatNumber(p.monthly_units_kwh)} kWh/month</div>
          </div>
        </section>

        <section className="grid grid-cols-2 gap-3 rounded-lg bg-primary/5 p-4 sm:grid-cols-4">
          <Stat label="System size" value={`${formatNumber(p.system_kw, 2)} kWp`} />
          <Stat label="Annual generation" value={`${formatNumber(p.annual_generation_kwh)} kWh`} />
          <Stat label="Est. monthly saving" value={formatPKR(monthlySavings)} />
          <Stat label="Payback period" value={`${formatNumber(p.payback_years, 1)} years`} />
        </section>

        <section>
          <h2 className="mb-2 text-sm font-semibold">Bill of Quantities</h2>
          <table className="w-full border-collapse">
            <thead>
              <tr className="bg-zinc-100 text-left text-xs uppercase tracking-wide text-zinc-600">
                <th className="p-2">#</th>
                <th className="p-2">Item & specification</th>
                <th className="p-2 text-right">Qty</th>
                <th className="p-2 text-right">Unit (PKR)</th>
                <th className="p-2 text-right">Amount (PKR)</th>
              </tr>
            </thead>
            <tbody>
              {boq.map((b, i) => (
                <tr key={b.item} className="border-b align-top">
                  <td className="p-2">{i + 1}</td>
                  <td className="p-2">
                    <div className="font-medium">{b.item}</div>
                    <div className="text-xs text-zinc-600">{b.spec}</div>
                  </td>
                  <td className="p-2 text-right tabular-nums">{b.qty}</td>
                  <td className="p-2 text-right tabular-nums">{formatNumber(b.unit)}</td>
                  <td className="p-2 text-right tabular-nums">{formatNumber(b.qty * b.unit)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="text-sm">
              <tr>
                <td colSpan={4} className="p-2 text-right">Subtotal</td>
                <td className="p-2 text-right tabular-nums">{formatNumber(p.subtotal_pkr)}</td>
              </tr>
              {Number(p.discount_pkr) > 0 && (
                <tr>
                  <td colSpan={4} className="p-2 text-right">Discount</td>
                  <td className="p-2 text-right tabular-nums">− {formatNumber(p.discount_pkr)}</td>
                </tr>
              )}
              <tr className={accent.fill}>
                <td colSpan={4} className="p-2 text-right font-semibold">Total (PKR)</td>
                <td className="p-2 text-right text-base font-bold tabular-nums">{formatNumber(p.total_pkr)}</td>
              </tr>
            </tfoot>
          </table>
        </section>

        <section className="grid gap-6 sm:grid-cols-2">
          <div>
            <h2 className="mb-1 text-sm font-semibold">Financial summary</h2>
            <ul className="space-y-0.5">
              <li>Year-1 savings: <b>{formatPKR(p.annual_savings_pkr)}</b> at PKR {formatNumber(p.tariff_pkr_per_kwh, 2)}/kWh</li>
              <li>Payback: <b>{formatNumber(p.payback_years, 1)} years</b></li>
              <li>25-year return on investment: <b>{formatNumber(p.roi_25y_pct, 0)}%</b></li>
              <li className="text-xs text-zinc-600">
                Model assumes {SIZING_DEFAULTS.specificYieldKwhPerKwpDay} kWh/kWp/day, {SIZING_DEFAULTS.tariffEscalation * 100}% tariff escalation,{" "}
                {SIZING_DEFAULTS.degradation * 100}% annual degradation.
              </li>
            </ul>
          </div>
          <div>
            <h2 className="mb-1 text-sm font-semibold">Terms & conditions</h2>
            <ol className="list-decimal space-y-0.5 pl-4 text-xs text-zinc-700">
              <li>Payment: 70% advance, 25% on material delivery, 5% on commissioning.</li>
              <li>Installation within 10–15 working days of advance payment.</li>
              <li>Net metering timeline subject to {p.lead?.disco} processing.</li>
              <li>Manufacturer warranties as stated; 12-year panel product and 25/30-year linear performance warranty.</li>
              <li>1-year free AMC (two cleaning visits) and 5-year workmanship warranty by {company.name}.</li>
              <li>Prices valid until {formatDate(p.valid_until)}; subject to exchange-rate variation.</li>
            </ol>
          </div>
        </section>

        {p.notes && (
          <section className="rounded-lg border border-dashed p-3 text-sm">
            <b>Notes:</b> {p.notes}
          </section>
        )}

        <footer className="flex items-end justify-between border-t pt-8 text-xs text-zinc-600">
          <div>
            <div className="mb-8">For {company.name}</div>
            <div className="w-48 border-t border-zinc-400 pt-1">Authorised signature</div>
          </div>
          <div>
            <div className="mb-8">Customer acceptance</div>
            <div className="w-48 border-t border-zinc-400 pt-1">Signature & date</div>
          </div>
        </footer>
      </article>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-xs text-zinc-600">{label}</div>
      <div className="text-base font-semibold tabular-nums">{value}</div>
    </div>
  );
}
