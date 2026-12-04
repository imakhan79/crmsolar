"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { BRANDS } from "@/lib/constants";
import { cn } from "@/lib/utils";

/** Segmented company filter (?brand=power|solar). Shown to every role. */
export function BrandFilter() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const value = params.get("brand");
  const options = [{ code: null, label: "Both" }, ...BRANDS.map((b) => ({ code: b.code, label: b.name }))];

  function select(code: string | null) {
    const sp = new URLSearchParams(params);
    if (code) sp.set("brand", code);
    else sp.delete("brand");
    router.push(`${pathname}${sp.size ? `?${sp}` : ""}`);
  }

  return (
    <div role="tablist" aria-label="Company" className="inline-flex flex-wrap rounded-lg border bg-background p-0.5">
      {options.map((o) => {
        const active = (o.code ?? null) === (BRANDS.some((b) => b.code === value) ? value : null);
        return (
          <button
            key={o.label}
            role="tab"
            aria-selected={active}
            onClick={() => select(o.code)}
            className={cn(
              "rounded-md px-3 py-1 text-sm transition-colors",
              active
                ? o.code === "solar"
                  ? "bg-green-700 text-white"
                  : "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
