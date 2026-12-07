/**
 * Solar sizing & financial model for Pakistan grid-tied / hybrid systems.
 * Pure functions — shared by the proposal builder (client) and server action (server re-computes).
 */
import type { Equipment } from "./types";

export const SIZING_DEFAULTS = {
  /** Blended residential/commercial tariff incl. taxes & FPA, PKR per kWh */
  tariffPkrPerKwh: 58,
  /** Avg specific yield in Punjab/Sindh, kWh per kWp per day (≈ 1,460 kWh/kWp/yr) */
  specificYieldKwhPerKwpDay: 4.0,
  /** Year-on-year module degradation */
  degradation: 0.005,
  /** Expected annual grid tariff escalation */
  tariffEscalation: 0.08,
  /** Per-kW balance-of-system rates, PKR */
  structurePerKw: 11000,
  bosPerKw: 14000,
  installationPerKw: 7000,
  /** DISCO net-metering application, demand notice & green meter, PKR */
  netMeteringResidential: 150000,
  netMeteringLarge: 350000,
};

export type SizingInput = {
  monthlyBillPkr: number;
  tariffPkrPerKwh: number;
  panel: Pick<Equipment, "id" | "rated_w" | "unit_price_pkr"> | null;
  inverter: Pick<Equipment, "id" | "capacity_kw" | "unit_price_pkr"> | null;
  inverterQty?: number;
  battery: Pick<Equipment, "id" | "capacity_kwh" | "unit_price_pkr"> | null;
  batteryQty: number;
  includeNetMetering: boolean;
  discountPkr: number;
  /** Optional override of target kW (else computed from bill) */
  targetKw?: number | null;
};

export type SizingResult = {
  monthlyUnitsKwh: number;
  requiredKw: number;
  panelQty: number;
  systemKw: number;
  inverterQty: number;
  inverterAcKw: number;
  dcAcRatio: number;
  lines: { label: string; qty: number; unit: number; amount: number }[];
  structureCost: number;
  bosCost: number;
  installationCost: number;
  netMeteringCost: number;
  subtotal: number;
  total: number;
  annualGenerationKwh: number;
  annualSavingsPkr: number;
  paybackYears: number;
  roi25yPct: number;
  savings25yPkr: number;
  cashflow: { year: number; savings: number; cumulative: number }[];
};

const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

export function calculateSizing(input: SizingInput): SizingResult {
  const d = SIZING_DEFAULTS;
  const tariff = input.tariffPkrPerKwh > 0 ? input.tariffPkrPerKwh : d.tariffPkrPerKwh;
  const monthlyUnitsKwh = Math.round(Math.max(0, input.monthlyBillPkr) / tariff);
  const requiredKw =
    input.targetKw && input.targetKw > 0
      ? input.targetKw
      : round(monthlyUnitsKwh / (30 * d.specificYieldKwhPerKwpDay), 2);

  const panelW = input.panel?.rated_w ?? 0;
  // Rounded first so a size that is an exact panel multiple (e.g. a revision's 9.36 kWp) doesn't gain a panel to float error.
  const panelQty = panelW > 0 ? Math.max(1, Math.ceil(round((requiredKw * 1000) / panelW, 6))) : 0;
  const systemKw = panelW > 0 ? round((panelQty * panelW) / 1000, 2) : requiredKw;

  const invKw = Number(input.inverter?.capacity_kw ?? 0);
  // Allow up to 1.3 DC/AC oversizing (standard for Pakistan string inverters).
  const inverterQty =
    input.inverterQty && input.inverterQty > 0
      ? input.inverterQty
      : invKw > 0
        ? Math.max(1, Math.ceil(systemKw / (invKw * 1.3)))
        : 0;
  const inverterAcKw = invKw * inverterQty;
  const dcAcRatio = inverterAcKw > 0 ? round(systemKw / inverterAcKw, 2) : 0;

  const lines: SizingResult["lines"] = [];
  if (input.panel && panelQty)
    lines.push({ label: "Solar modules", qty: panelQty, unit: Number(input.panel.unit_price_pkr), amount: panelQty * Number(input.panel.unit_price_pkr) });
  if (input.inverter && inverterQty)
    lines.push({ label: "Inverter", qty: inverterQty, unit: Number(input.inverter.unit_price_pkr), amount: inverterQty * Number(input.inverter.unit_price_pkr) });
  if (input.battery && input.batteryQty > 0)
    lines.push({ label: "Lithium battery", qty: input.batteryQty, unit: Number(input.battery.unit_price_pkr), amount: input.batteryQty * Number(input.battery.unit_price_pkr) });

  const structureCost = Math.round(systemKw * d.structurePerKw);
  const bosCost = Math.round(systemKw * d.bosPerKw);
  const installationCost = Math.round(systemKw * d.installationPerKw);
  const netMeteringCost = input.includeNetMetering ? (systemKw > 25 ? d.netMeteringLarge : d.netMeteringResidential) : 0;

  const equipment = lines.reduce((s, l) => s + l.amount, 0);
  const subtotal = equipment + structureCost + bosCost + installationCost + netMeteringCost;
  const total = Math.max(0, subtotal - Math.max(0, input.discountPkr));

  const annualGenerationKwh = Math.round(systemKw * d.specificYieldKwhPerKwpDay * 365);
  const annualSavingsPkr = Math.round(annualGenerationKwh * tariff);

  // 25-year cashflow with degradation and tariff escalation
  let cumulative = -total;
  let paybackYears = 0;
  let savings25yPkr = 0;
  const cashflow: SizingResult["cashflow"] = [];
  for (let y = 1; y <= 25; y++) {
    const s = annualSavingsPkr * (1 - d.degradation) ** (y - 1) * (1 + d.tariffEscalation) ** (y - 1);
    const prev = cumulative;
    cumulative += s;
    savings25yPkr += s;
    if (!paybackYears && cumulative >= 0 && s > 0) paybackYears = y - 1 + -prev / s;
    cashflow.push({ year: y, savings: Math.round(s), cumulative: Math.round(cumulative) });
  }
  if (!paybackYears) paybackYears = annualSavingsPkr > 0 ? total / annualSavingsPkr : 0;
  const roi25yPct = total > 0 ? ((savings25yPkr - total) / total) * 100 : 0;

  return {
    monthlyUnitsKwh,
    requiredKw,
    panelQty,
    systemKw,
    inverterQty,
    inverterAcKw,
    dcAcRatio,
    lines,
    structureCost,
    bosCost,
    installationCost,
    netMeteringCost,
    subtotal,
    total,
    annualGenerationKwh,
    annualSavingsPkr,
    paybackYears: round(paybackYears, 2),
    roi25yPct: round(roi25yPct, 2),
    savings25yPkr: Math.round(savings25yPkr),
    cashflow,
  };
}

/** Pick the smallest inverter that keeps DC/AC ≤ 1.3 with one unit, else the largest available. */
export function suggestInverter<T extends Pick<Equipment, "capacity_kw">>(inverters: T[], systemKw: number, hybrid = false) {
  const pool = inverters.filter((i) => Number(i.capacity_kw) > 0);
  const sorted = [...pool].sort((a, b) => Number(a.capacity_kw) - Number(b.capacity_kw));
  const preferred = hybrid ? sorted.filter((i) => (i as unknown as Equipment).is_hybrid) : sorted;
  const list = preferred.length ? preferred : sorted;
  return list.find((i) => Number(i.capacity_kw) * 1.3 >= systemKw) ?? list[list.length - 1] ?? null;
}
