"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Battery, Calculator, PanelTop, Zap } from "lucide-react";
import { createProposal } from "@/lib/actions/proposals";
import { calculateSizing, SIZING_DEFAULTS, suggestInverter } from "@/lib/solar";
import { formatNumber, formatPKR } from "@/lib/format";
import type { Equipment } from "@/lib/types";
import { toastResult } from "@/components/app/toast-result";
import { NativeSelect } from "@/components/app/native-select";
import { Field } from "@/components/app/field";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Separator } from "@/components/ui/separator";

/** Starting values when revising an issued quotation (its lead is fixed). */
export type RevisionStart = {
  id: string;
  proposalNo: string;
  monthlyBill: number;
  tariff: number;
  targetKw: number;
  panelId: string;
  inverterId: string | null;
  batteryId: string | null;
  batteryQty: number;
  netMetering: boolean;
  discount: number;
  notes: string;
};

export function ProposalBuilder({
  leads,
  catalog,
  initialLeadId,
  revision,
}: {
  leads: { id: string; label: string; monthlyBill: number }[];
  catalog: Equipment[];
  initialLeadId?: string;
  revision?: RevisionStart;
}) {
  const router = useRouter();
  const panels = catalog.filter((c) => c.type === "panel");
  const inverters = catalog.filter((c) => c.type === "inverter");
  const batteries = catalog.filter((c) => c.type === "battery");

  const firstLead = leads.find((l) => l.id === initialLeadId) ?? leads[0];
  const [leadId, setLeadId] = useState(firstLead?.id ?? "");
  // A revision starts from the original; items no longer on sale fall back to the defaults.
  const has = (list: Equipment[], id: string | null | undefined) => !!id && list.some((e) => e.id === id);
  const [bill, setBill] = useState(revision?.monthlyBill || firstLead?.monthlyBill || 50000);
  const [tariff, setTariff] = useState(revision?.tariff ?? SIZING_DEFAULTS.tariffPkrPerKwh);
  const [targetKw, setTargetKw] = useState<number | "">(revision?.targetKw ?? "");
  const [panelId, setPanelId] = useState(has(panels, revision?.panelId) ? revision!.panelId : (panels[0]?.id ?? ""));
  const [inverterId, setInverterId] = useState<string>(has(inverters, revision?.inverterId) ? revision!.inverterId! : "auto");
  const [withBattery, setWithBattery] = useState(has(batteries, revision?.batteryId) && (revision?.batteryQty ?? 0) > 0);
  const [batteryId, setBatteryId] = useState(has(batteries, revision?.batteryId) ? revision!.batteryId! : (batteries[0]?.id ?? ""));
  const [batteryQty, setBatteryQty] = useState(Math.max(1, revision?.batteryQty ?? 1));
  const [netMetering, setNetMetering] = useState(revision?.netMetering ?? true);
  const [discount, setDiscount] = useState(revision?.discount ?? 0);
  const [notes, setNotes] = useState(revision?.notes ?? "");
  const [pending, startTransition] = useTransition();

  const panel = panels.find((p) => p.id === panelId) ?? null;
  const battery = withBattery ? (batteries.find((b) => b.id === batteryId) ?? null) : null;

  // First pass to know system size, then pick inverter
  const prelim = calculateSizing({
        monthlyBillPkr: bill,
        tariffPkrPerKwh: tariff,
        targetKw: targetKw || null,
        panel,
        inverter: null,
        battery: null,
        batteryQty: 0,
        includeNetMetering: false,
        discountPkr: 0,
      });
  const autoInverter = suggestInverter(inverters, prelim.systemKw, withBattery);
  const inverter = inverterId === "auto" ? autoInverter : (inverters.find((i) => i.id === inverterId) ?? null);

  const r = calculateSizing({
        monthlyBillPkr: bill,
        tariffPkrPerKwh: tariff,
        targetKw: targetKw || null,
        panel,
        inverter,
        battery,
        batteryQty: withBattery ? batteryQty : 0,
        includeNetMetering: netMetering,
        discountPkr: discount,
      });

  function selectLead(id: string) {
    setLeadId(id);
    const l = leads.find((x) => x.id === id);
    if (l?.monthlyBill) setBill(l.monthlyBill);
  }

  function submit() {
    if (!leadId || !panel || !inverter) return;
    startTransition(async () => {
      const res = await createProposal({
        leadId,
        monthlyBillPkr: bill,
        tariffPkrPerKwh: tariff,
        targetKw: targetKw || null,
        panelId: panel.id,
        inverterId: inverter.id,
        inverterQty: r.inverterQty,
        batteryId: battery?.id ?? null,
        batteryQty: withBattery ? batteryQty : 0,
        includeNetMetering: netMetering,
        discountPkr: discount,
        notes,
        reviseOf: revision?.id ?? null,
      });
      toastResult(res);
      if (res.ok && res.id) router.push(`/dashboard/proposals/${res.id}`);
    });
  }

  if (!leads.length)
    return <Card className="p-8 text-center text-sm text-muted-foreground">No open leads available. Create a lead first.</Card>;

  return (
    <div className="grid gap-4 xl:grid-cols-5">
      <div className="space-y-4 xl:col-span-3">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><Calculator className="size-4" /> Customer & consumption</CardTitle>
            <CardDescription>Units = bill ÷ tariff; size = units ÷ (30 × {SIZING_DEFAULTS.specificYieldKwhPerKwpDay} kWh/kWp/day)</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2">
            <Field label="Lead" htmlFor="lead" className="sm:col-span-2">
              <NativeSelect id="lead" value={leadId} onChange={(e) => selectLead(e.target.value)} disabled={!!revision}>
                {leads.map((l) => (
                  <option key={l.id} value={l.id}>{l.label}</option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Monthly bill (PKR)" htmlFor="bill">
              <Input id="bill" type="number" min={0} step={500} value={bill} onChange={(e) => setBill(Number(e.target.value))} />
            </Field>
            <Field label="Avg. tariff (PKR/kWh, incl. taxes)" htmlFor="tariff">
              <Input id="tariff" type="number" min={1} step={0.5} value={tariff} onChange={(e) => setTariff(Number(e.target.value))} />
            </Field>
            <Field label="Override system size (kWp)" htmlFor="target">
              <Input
                id="target"
                type="number"
                min={0}
                step={0.5}
                placeholder={`Auto: ${prelim.requiredKw} kWp`}
                value={targetKw}
                onChange={(e) => setTargetKw(e.target.value === "" ? "" : Number(e.target.value))}
              />
            </Field>
            <div className="rounded-lg bg-muted/60 p-3 text-sm">
              <div className="text-muted-foreground">Estimated consumption</div>
              <div className="font-semibold tabular-nums">{formatNumber(r.monthlyUnitsKwh)} kWh / month</div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><PanelTop className="size-4" /> Equipment (Tier-1)</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2">
            <Field label="Solar panels" htmlFor="panel" className="sm:col-span-2">
              <NativeSelect id="panel" value={panelId} onChange={(e) => setPanelId(e.target.value)}>
                {panels.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.brand} {p.model} · {p.rated_w} Wp · {formatPKR(p.unit_price_pkr)}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Inverter" htmlFor="inverter" className="sm:col-span-2">
              <NativeSelect id="inverter" value={inverterId} onChange={(e) => setInverterId(e.target.value)}>
                <option value="auto">
                  Auto-select{autoInverter ? ` → ${autoInverter.brand} ${autoInverter.model}` : ""}
                </option>
                {inverters.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.brand} {i.model} · {i.capacity_kw} kW{i.is_hybrid ? " hybrid" : ""} · {formatPKR(i.unit_price_pkr)}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <div className="flex items-center gap-3 sm:col-span-2">
              <Switch checked={withBattery} onCheckedChange={setWithBattery} id="battery-toggle" aria-label="Include lithium battery" />
              <label htmlFor="battery-toggle" className="flex items-center gap-1.5 text-sm">
                <Battery className="size-4" /> Add lithium battery backup (hybrid)
              </label>
            </div>
            {withBattery && (
              <>
                <Field label="Battery" htmlFor="battery">
                  <NativeSelect id="battery" value={batteryId} onChange={(e) => setBatteryId(e.target.value)}>
                    {batteries.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.brand} {b.model} · {formatPKR(b.unit_price_pkr)}
                      </option>
                    ))}
                  </NativeSelect>
                </Field>
                <Field label="Quantity" htmlFor="bqty">
                  <Input id="bqty" type="number" min={1} max={20} value={batteryQty} onChange={(e) => setBatteryQty(Math.max(1, Number(e.target.value)))} />
                </Field>
              </>
            )}
            {inverter && !inverter.is_hybrid && withBattery && (
              <p className="text-xs text-amber-700 sm:col-span-2">Selected inverter is not hybrid. Choose a hybrid model to charge batteries.</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Commercials</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2">
            <div className="flex items-center gap-3">
              <Switch checked={netMetering} onCheckedChange={setNetMetering} id="nm" aria-label="Include net metering" />
              <label htmlFor="nm" className="text-sm">Include DISCO net metering (green meter)</label>
            </div>
            <Field label="Discount (PKR)" htmlFor="discount">
              <Input id="discount" type="number" min={0} step={1000} value={discount} onChange={(e) => setDiscount(Math.max(0, Number(e.target.value) || 0))} />
              <p className="text-xs text-muted-foreground">Up to 25% of subtotal; branch managers can approve more.</p>
            </Field>
            <Field label="Notes on quotation" htmlFor="notes" className="sm:col-span-2">
              <Textarea id="notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Elevated structure 7 ft, 1-year free AMC" />
            </Field>
          </CardContent>
        </Card>
      </div>

      <div className="xl:col-span-2">
        <Card className="sticky top-20">
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><Zap className="size-4 text-amber-500" /> {formatNumber(r.systemKw, 2)} kWp system</CardTitle>
            <CardDescription>
              {r.panelQty} × {panel?.rated_w} Wp · {r.inverterQty} × {inverter?.capacity_kw ?? "—"} kW inverter · DC/AC {r.dcAcRatio}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <div className="space-y-1.5">
              {r.lines.map((l) => (
                <Row key={l.label} label={`${l.label} × ${l.qty}`} value={formatPKR(l.amount)} />
              ))}
              <Row label="Mounting structure" value={formatPKR(r.structureCost)} />
              <Row label="BOS (DC/AC cables, breakers, SPD, earthing)" value={formatPKR(r.bosCost)} />
              <Row label="Installation & commissioning" value={formatPKR(r.installationCost)} />
              {netMetering && <Row label="Net metering (DISCO)" value={formatPKR(r.netMeteringCost)} />}
              <Separator />
              <Row label="Subtotal" value={formatPKR(r.subtotal)} />
              {discount > 0 && <Row label="Discount" value={`− ${formatPKR(discount)}`} />}
              <Row label="Total" value={formatPKR(r.total)} strong />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Metric label="Annual generation" value={`${formatNumber(r.annualGenerationKwh)} kWh`} />
              <Metric label="Year-1 savings" value={formatPKR(r.annualSavingsPkr)} />
              <Metric label="Payback" value={`${formatNumber(r.paybackYears, 1)} years`} />
              <Metric label="25-yr ROI" value={`${formatNumber(r.roi25yPct, 0)}%`} />
            </div>
            <p className="text-xs text-muted-foreground">
              Assumes {SIZING_DEFAULTS.tariffEscalation * 100}% annual tariff escalation and {SIZING_DEFAULTS.degradation * 100}% panel degradation.
              Final prices are recalculated on the server.
            </p>
            <Button className="h-10 w-full" onClick={submit} disabled={pending || !panel || !inverter || r.total <= 0}>
              {pending ? "Generating…" : revision ? `Issue revision of ${revision.proposalNo}` : "Generate quotation"}
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={strong ? "flex justify-between text-base font-semibold" : "flex justify-between gap-3"}>
      <span className={strong ? "" : "text-muted-foreground"}>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-muted/60 p-2.5">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="font-semibold tabular-nums">{value}</div>
    </div>
  );
}
