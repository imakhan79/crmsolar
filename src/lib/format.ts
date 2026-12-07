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

const ONES = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

function below1000(n: number): string {
  const h = Math.floor(n / 100);
  const r = n % 100;
  const rest = r < 20 ? ONES[r] : `${TENS[Math.floor(r / 10)]}${r % 10 ? `-${ONES[r % 10]}` : ""}`;
  return [h ? `${ONES[h]} hundred` : "", rest].filter(Boolean).join(" ");
}

/** Whole number in words, Pakistani grouping: 1,250,000 -> "twelve lakh fifty thousand". */
function integerInWords(n: number): string {
  if (n === 0) return "zero";
  const parts: string[] = [];
  const crore = Math.floor(n / 1e7);
  if (crore) parts.push(`${integerInWords(crore)} crore`);
  let rest = n % 1e7;
  const lakh = Math.floor(rest / 1e5);
  if (lakh) parts.push(`${below1000(lakh)} lakh`);
  rest %= 1e5;
  const thousand = Math.floor(rest / 1000);
  if (thousand) parts.push(`${below1000(thousand)} thousand`);
  rest %= 1000;
  if (rest) parts.push(below1000(rest));
  return parts.join(" ");
}

/** For receipts and invoices: "Twelve lakh fifty thousand rupees only" (paisa when there are any). */
export function amountInWords(amount: number | null | undefined) {
  const v = Math.round(Math.abs(Number(amount ?? 0)) * 100);
  const rupees = Math.floor(v / 100);
  const paisa = v % 100;
  const words = `${integerInWords(rupees)} rupee${rupees === 1 ? "" : "s"}${paisa ? ` and ${integerInWords(paisa)} paisa` : ""} only`;
  return words.charAt(0).toUpperCase() + words.slice(1);
}
