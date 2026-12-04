"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Search } from "lucide-react";
import { NativeSelect } from "@/components/app/native-select";
import { EQUIPMENT_TYPES } from "@/lib/constants";
import { Input } from "@/components/ui/input";

export function WarrantySearch({ query, type, status }: { query: string; type: string; status: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [q, setQ] = useState(query);

  function push(patch: Record<string, string>) {
    const sp = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) sp.set(k, v);
      else sp.delete(k);
    }
    router.replace(`${pathname}${sp.size ? `?${sp}` : ""}`);
  }

  useEffect(() => {
    if (q === query) return;
    const t = setTimeout(() => push({ q }), 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="relative w-full max-w-sm">
        <Search className="absolute left-2.5 top-2 size-4 text-muted-foreground" />
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search serial, batch, customer or project #"
          className="pl-8"
          aria-label="Search warranty vault"
        />
      </div>
      <NativeSelect aria-label="Equipment type" className="w-40" value={type} onChange={(e) => push({ type: e.target.value })}>
        <option value="">All equipment</option>
        {EQUIPMENT_TYPES.map((t) => (
          <option key={t.value} value={t.value}>{t.plural}</option>
        ))}
      </NativeSelect>
      <NativeSelect aria-label="Warranty status" className="w-48" value={status} onChange={(e) => push({ status: e.target.value })}>
        <option value="">Any warranty status</option>
        <option value="expiring">Expiring within 6 months</option>
        <option value="expired">Expired</option>
      </NativeSelect>
    </div>
  );
}
