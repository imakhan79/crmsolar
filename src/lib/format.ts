const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });

export function formatPKR(n: number | null | undefined) {
  if (n == null || Number.isNaN(Number(n))) return "—";
  return `PKR ${pkr.format(Number(n))}`;
}

/** Compact PKR: 1.2 Cr / 45.6 Lac / 85,000 */
export function formatPKRCompact(n: number | null | undefined) {
  if (n == null) return "—";
  const v = Number(n);
  if (Math.abs(v) >= 1e7) return `PKR ${(v / 1e7).toFixed(2)} Cr`;
  if (Math.abs(v) >= 1e5) return `PKR ${(v / 1e5).toFixed(1)} Lac`;
  return `PKR ${pkr.format(v)}`;
}

export function formatNumber(n: number | null | undefined, digits = 0) {
  if (n == null) return "—";
  return new Intl.NumberFormat("en-PK", { maximumFractionDigits: digits }).format(Number(n));
}

export function formatDate(d: string | Date | null | undefined) {
  if (!d) return "—";
  return new Date(d).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Karachi" });
}

export function formatDateTime(d: string | Date | null | undefined) {
  if (!d) return "—";
  return new Date(d).toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Karachi",
  });
}

export function daysSince(d: string | Date | null | undefined, now = Date.now()) {
  if (!d) return 0;
  return Math.floor((now - new Date(d).getTime()) / 86_400_000);
}

export function daysUntil(d: string | Date | null | undefined, now = Date.now()) {
  if (!d) return 0;
  return Math.ceil((new Date(d).getTime() - now) / 86_400_000);
}

/** Request-time clock for server components. */
export function nowMs() {
  return Date.now();
}
