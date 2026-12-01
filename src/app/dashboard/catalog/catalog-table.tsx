"use client";

import { useTransition } from "react";
import { setCatalogActive } from "@/lib/actions/catalog";
import { formatPKR } from "@/lib/format";
import type { Equipment } from "@/lib/types";
import { toastResult } from "@/components/app/toast-result";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CatalogItemDialog } from "./catalog-item-dialog";

const rating = (e: Equipment) =>
  e.type === "panel"
    ? `${e.rated_w} Wp`
    : e.type === "inverter"
      ? `${Number(e.capacity_kw)} kW${e.is_hybrid ? " · hybrid" : ""}`
      : `${Number(e.capacity_kwh)} kWh`;

export function CatalogTable({ items }: { items: Equipment[] }) {
  const [pending, startTransition] = useTransition();
  return (
    <Card className="overflow-x-auto p-0">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Type</TableHead>
            <TableHead>Brand / model</TableHead>
            <TableHead>Rating</TableHead>
            <TableHead className="text-right">Unit price</TableHead>
            <TableHead className="text-right">Warranty</TableHead>
            <TableHead>In proposals</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((e) => (
            <TableRow key={e.id} className={e.is_active ? undefined : "opacity-60"}>
              <TableCell><Badge variant="outline" className="capitalize">{e.type}</Badge></TableCell>
              <TableCell>
                <div className="font-medium">{e.brand}</div>
                <div className="text-xs text-muted-foreground">{e.model}{e.tier ? ` · ${e.tier}` : ""}</div>
              </TableCell>
              <TableCell className="tabular-nums">{rating(e)}</TableCell>
              <TableCell className="text-right tabular-nums">{formatPKR(e.unit_price_pkr)}</TableCell>
              <TableCell className="text-right tabular-nums">{e.warranty_years} yr</TableCell>
              <TableCell>
                <Switch
                  checked={e.is_active}
                  disabled={pending}
                  onCheckedChange={(v) => startTransition(async () => toastResult(await setCatalogActive(e.id, v)))}
                  aria-label={`Offer ${e.brand} ${e.model} in proposals`}
                />
              </TableCell>
              <TableCell className="text-right"><CatalogItemDialog item={e} /></TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Card>
  );
}
