"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { BRANCHES } from "@/lib/constants";
import { cn } from "@/lib/utils";

/** Segmented branch filter (?branch=LHR). Only rendered for super admins. */
export function BranchFilter({ value }: { value: string | null }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const options = [{ code: null, label: "All" }, ...BRANCHES.map((b) => ({ code: b.code, label: b.city }))];

  function select(code: string | null) {
    const sp = new URLSearchParams(params);
    if (code) sp.set("branch", code);
    else sp.delete("branch");
    router.push(`${pathname}${sp.size ? `?${sp}` : ""}`);
  }

  return (
    <div role="tablist" aria-label="Branch" className="inline-flex flex-wrap rounded-lg border bg-background p-0.5">
      {options.map((o) => {
        const active = (o.code ?? null) === (value ?? null);
        return (
          <button
            key={o.label}
            role="tab"
            aria-selected={active}
            onClick={() => select(o.code)}
            className={cn(
              "rounded-md px-3 py-1 text-sm transition-colors",
              active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
