"use client";

import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { EQUIPMENT_TYPES } from "@/lib/constants";
import { formatNumber, formatPKR } from "@/lib/format";
import type { EquipmentType } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export type StockRow = {
  id: string;
  type: EquipmentType;
  label: string;
  tier: string | null;
  price: number;
  reorder: number;
  /** On hand per shown branch, in the same order as `branches`. */
  perBranch: number[];
};

export function StockTable({ rows, branches }: { rows: StockRow[]; branches: { id: number; label: string }[] }) {
  const [type, setType] = useState<EquipmentType | "">("");
  const [query, setQuery] = useState("");
  const [onlyLow, setOnlyLow] = useState(false);
  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (type && r.type !== type) return false;
      if (q && !r.label.toLowerCase().includes(q)) return false;
      if (onlyLow && !(r.reorder > 0 && r.perBranch.some((n) => n <= r.reorder))) return false;
      return true;
    });
  }, [rows, type, query, onlyLow]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex flex-wrap rounded-lg border p-0.5">
          {[{ value: "" as const, plural: "All" }, ...EQUIPMENT_TYPES].map((t) => (
            <button
              key={t.value}
              onClick={() => setType(t.value)}
              className={cn(
                "rounded-md px-3 py-1 text-sm transition-colors",
                type === t.value ? "bg-primary font-medium text-primary-foreground" : "text-muted-foreground hover:text-foreground"
              )}
            >
              {t.plural}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={onlyLow} onChange={(e) => setOnlyLow(e.target.checked)} className="size-4" /> Low stock only
        </label>
        <div className="relative ml-auto w-full max-w-xs">
          <Search className="absolute left-2.5 top-2 size-4 text-muted-foreground" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search model" className="pl-8" />
        </div>
      </div>
      <Card className="overflow-x-auto p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Item</TableHead>
              {branches.map((b) => (
                <TableHead key={b.id} className="text-right">{b.label}</TableHead>
              ))}
              {branches.length > 1 && <TableHead className="text-right">Total</TableHead>}
              <TableHead className="text-right">Alert at</TableHead>
              <TableHead className="text-right">Value</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.length === 0 && (
              <TableRow>
                <TableCell colSpan={branches.length + 4} className="py-8 text-center text-muted-foreground">Nothing matches.</TableCell>
              </TableRow>
            )}
            {list.map((r) => {
              const total = r.perBranch.reduce((s, n) => s + n, 0);
              return (
                <TableRow key={r.id}>
                  <TableCell>
                    <div className="font-medium">{r.label}</div>
                    <div className="text-xs text-muted-foreground">
                      {EQUIPMENT_TYPES.find((t) => t.value === r.type)?.label}
                      {r.tier ? ` · ${r.tier}` : ""}
                    </div>
                  </TableCell>
                  {r.perBranch.map((n, i) => (
                    <TableCell key={branches[i].id} className="text-right tabular-nums">
                      {r.reorder > 0 && n <= 0 ? (
                        <Badge className="bg-primary text-primary-foreground">Out</Badge>
                      ) : n === 0 ? (
                        <span className="text-muted-foreground">0</span>
                      ) : r.reorder > 0 && n <= r.reorder ? (
                        <Badge className="bg-amber-100 text-amber-800">{formatNumber(n)} low</Badge>
                      ) : (
                        formatNumber(n)
                      )}
                    </TableCell>
                  ))}
                  {branches.length > 1 && <TableCell className="text-right font-medium tabular-nums">{formatNumber(total)}</TableCell>}
                  <TableCell className="text-right tabular-nums text-muted-foreground">{r.reorder || "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {r.price > 0 ? formatPKR(total * r.price) : <span className="text-xs text-amber-700">no price</span>}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}
