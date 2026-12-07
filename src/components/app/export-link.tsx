import { Download } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";

/** CSV download of a list with the page's current filters (branch, company, status, account). */
export function ExportLink({ kind, searchParams }: { kind: "leads" | "orders" | "stock" | "tickets" | "accounts"; searchParams: Record<string, string | string[] | undefined> }) {
  const p = new URLSearchParams();
  for (const k of ["branch", "brand", "status", "account"]) {
    const v = searchParams[k];
    if (typeof v === "string") p.set(k, v);
  }
  return (
    <a href={`/dashboard/export/${kind}${p.size ? `?${p}` : ""}`} className={buttonVariants({ variant: "outline" })} download>
      <Download /> Export CSV
    </a>
  );
}
