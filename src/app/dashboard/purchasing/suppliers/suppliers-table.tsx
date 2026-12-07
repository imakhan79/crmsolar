"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { Search } from "lucide-react";
import { setSupplierActive } from "@/lib/actions/purchasing";
import { formatPKR } from "@/lib/format";
import type { Supplier } from "@/lib/types";
import { toastResult } from "@/components/app/toast-result";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { SupplierDialog } from "./supplier-dialog";

export type SupplierRow = Supplier & { openPos: number; purchased: number };

export function SuppliersTable({ rows }: { rows: SupplierRow[] }) {
  const [query, setQuery] = useState("");
  const [pending, startTransition] = useTransition();
  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((s) => [s.name, s.contact_person, s.phone, s.email, s.ntn].some((v) => v?.toLowerCase().includes(q)));
  }, [rows, query]);

  return (
    <div className="space-y-3">
      <div className="relative max-w-xs">
        <Search className="absolute left-2.5 top-2 size-4 text-muted-foreground" />
        <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, contact, NTN" className="pl-8" />
      </div>
      <Card className="overflow-x-auto p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Supplier</TableHead>
              <TableHead>Contact</TableHead>
              <TableHead>NTN</TableHead>
              <TableHead className="text-right">Open POs</TableHead>
              <TableHead className="text-right">Purchased (placed POs)</TableHead>
              <TableHead>Active</TableHead>
              <TableHead className="w-10" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.length === 0 && (
              <TableRow>
                <TableCell colSpan={7} className="py-8 text-center text-muted-foreground">
                  {rows.length ? "No suppliers match." : "No suppliers yet. Add the first one."}
                </TableCell>
              </TableRow>
            )}
            {list.map((s) => (
              <TableRow key={s.id} className={s.is_active ? undefined : "text-muted-foreground"}>
                <TableCell>
                  <Link href={`/dashboard/purchasing?supplier=${s.id}&status=all`} className="font-medium hover:text-primary hover:underline">
                    {s.name}
                  </Link>
                  {s.address && <div className="max-w-64 truncate text-xs text-muted-foreground">{s.address}</div>}
                </TableCell>
                <TableCell className="text-sm">
                  <div>{s.contact_person ?? "—"}</div>
                  <div className="text-xs text-muted-foreground">{[s.phone, s.email].filter(Boolean).join(" · ")}</div>
                </TableCell>
                <TableCell className="font-mono text-xs">{s.ntn ?? "—"}</TableCell>
                <TableCell className="text-right tabular-nums">{s.openPos || "—"}</TableCell>
                <TableCell className="text-right tabular-nums">{s.purchased ? formatPKR(s.purchased) : "—"}</TableCell>
                <TableCell>
                  <Switch
                    checked={s.is_active}
                    disabled={pending}
                    aria-label={`${s.name} active`}
                    onCheckedChange={(v) => startTransition(async () => toastResult(await setSupplierActive(s.id, v)))}
                  />
                </TableCell>
                <TableCell>
                  <SupplierDialog supplier={s} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}
