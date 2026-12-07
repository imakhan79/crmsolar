"use client";

import { useActionState, useMemo, useState, useTransition } from "react";
import { Plus, Trash2 } from "lucide-react";
import { addPoItem, removePoItem, updatePoDetails, updatePoItem } from "@/lib/actions/purchasing";
import { EQUIPMENT_TYPES } from "@/lib/constants";
import { formatNumber, formatPKR } from "@/lib/format";
import type { ActionResult, EquipmentType } from "@/lib/types";
import { toastResult } from "@/components/app/toast-result";
import { NativeSelect } from "@/components/app/native-select";
import { Field } from "@/components/app/field";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";

/** A catalog item, with what was last paid for it on a PO (if anything) and stock at the branch. */
export type PoCatalogOption = { id: string; type: EquipmentType; label: string; lastCost: number | null; onHand: number };
export type PoLineRow = { id: string; equipment_id: string; label: string; qty: number; unit_cost_pkr: number; received_qty: number };

/** Draft editor: add catalog items at cost, change quantity and cost, remove lines. */
export function PoLinesEditor({ poId, lines, catalog }: { poId: string; lines: PoLineRow[]; catalog: PoCatalogOption[] }) {
  const [pending, startTransition] = useTransition();
  const [itemId, setItemId] = useState("");
  const [qty, setQty] = useState("1");
  const [cost, setCost] = useState("");
  const byType = useMemo(
    () => EQUIPMENT_TYPES.map((t) => ({ ...t, items: catalog.filter((c) => c.type === t.value) })).filter((g) => g.items.length),
    [catalog]
  );

  function add() {
    if (!itemId || cost === "") return;
    startTransition(async () => {
      const res = await addPoItem(poId, itemId, Number(qty), Number(cost));
      toastResult(res);
      if (res.ok) {
        setItemId("");
        setQty("1");
        setCost("");
      }
    });
  }

  return (
    <Card className="print:hidden">
      <CardHeader>
        <CardTitle>Items</CardTitle>
        <CardDescription>Enter the supplier&apos;s cost per unit. The last cost paid is filled in when there is one.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Item</TableHead>
                <TableHead className="w-24">Qty</TableHead>
                <TableHead className="w-36">Unit cost</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead className="w-10" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {lines.length === 0 && (
                <TableRow>
                  <TableCell colSpan={5} className="py-6 text-center text-muted-foreground">No items yet. Add the first one below.</TableCell>
                </TableRow>
              )}
              {lines.map((l) => (
                <LineEditor key={`${l.id}-${l.qty}-${l.unit_cost_pkr}`} poId={poId} line={l} />
              ))}
            </TableBody>
          </Table>
        </div>

        <div className="grid gap-2 rounded-lg border border-dashed p-3 sm:grid-cols-[1fr_6rem_9rem_auto] sm:items-end">
          <Field label="Add item" htmlFor="po-add-item">
            <NativeSelect
              id="po-add-item"
              value={itemId}
              onChange={(e) => {
                setItemId(e.target.value);
                const c = catalog.find((x) => x.id === e.target.value);
                setCost(c?.lastCost != null ? String(c.lastCost) : "");
              }}
            >
              <option value="">Choose from the catalog…</option>
              {byType.map((g) => (
                <optgroup key={g.value} label={g.plural}>
                  {g.items.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label} · {formatNumber(c.onHand)} in stock{c.lastCost != null ? ` · last cost ${formatPKR(c.lastCost)}` : ""}
                    </option>
                  ))}
                </optgroup>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Qty" htmlFor="po-add-qty">
            <Input id="po-add-qty" type="number" min={1} step={1} value={qty} onChange={(e) => setQty(e.target.value)} />
          </Field>
          <Field label="Unit cost *" htmlFor="po-add-cost">
            <Input id="po-add-cost" type="number" min={0} step="any" value={cost} onChange={(e) => setCost(e.target.value)} />
          </Field>
          <Button onClick={add} disabled={pending || !itemId || Number(qty) < 1 || cost === ""}>
            <Plus /> Add
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function LineEditor({ poId, line }: { poId: string; line: PoLineRow }) {
  const [qty, setQty] = useState(String(line.qty));
  const [cost, setCost] = useState(String(line.unit_cost_pkr));
  const [pending, startTransition] = useTransition();
  const dirty = Number(qty) !== line.qty || Number(cost) !== line.unit_cost_pkr;
  const save = () =>
    dirty &&
    startTransition(async () => {
      const res = await updatePoItem(poId, line.id, Number(qty), Number(cost));
      if (!res.ok) toastResult(res);
    });

  return (
    <TableRow>
      <TableCell className="font-medium">{line.label}</TableCell>
      <TableCell>
        <Input aria-label={`Quantity of ${line.label}`} type="number" min={1} step={1} value={qty} onChange={(e) => setQty(e.target.value)} onBlur={save} disabled={pending} />
      </TableCell>
      <TableCell>
        <Input aria-label={`Unit cost of ${line.label}`} type="number" min={0} step="any" value={cost} onChange={(e) => setCost(e.target.value)} onBlur={save} disabled={pending} />
      </TableCell>
      <TableCell className="text-right tabular-nums">{formatPKR(Number(qty) * Number(cost))}</TableCell>
      <TableCell>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Remove ${line.label}`}
          disabled={pending}
          onClick={() => startTransition(async () => toastResult(await removePoItem(poId, line.id)))}
        >
          <Trash2 />
        </Button>
      </TableCell>
    </TableRow>
  );
}

/** Supplier (draft only), supplier's reference, expected date and notes. */
export function PoDetailsForm({
  id,
  isDraft,
  supplierId,
  suppliers,
  supplierRef,
  expectedOn,
  notes,
}: {
  id: string;
  isDraft: boolean;
  supplierId: string;
  suppliers: { id: string; name: string }[];
  supplierRef: string | null;
  expectedOn: string | null;
  notes: string | null;
}) {
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(async (prev, fd) => {
    const res = await updatePoDetails(prev, fd);
    toastResult(res);
    return res;
  }, null);
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-2">
      <input type="hidden" name="id" value={id} />
      {isDraft && (
        <Field label="Supplier" htmlFor="po-supplier" className="sm:col-span-2">
          <NativeSelect id="po-supplier" name="supplier_id" defaultValue={supplierId}>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </NativeSelect>
        </Field>
      )}
      <Field label="Supplier's reference" htmlFor="po-ref">
        <Input id="po-ref" name="supplier_ref" maxLength={200} defaultValue={supplierRef ?? ""} placeholder="Proforma / invoice no." />
      </Field>
      <Field label="Expected delivery" htmlFor="po-expected">
        <Input id="po-expected" name="expected_on" type="date" defaultValue={expectedOn ?? ""} />
      </Field>
      <Field label="Notes on the PO" htmlFor="po-notes" className="sm:col-span-2">
        <Textarea id="po-notes" name="notes" rows={2} maxLength={2000} defaultValue={notes ?? ""} placeholder="Payment terms, delivery instructions…" />
      </Field>
      {state && !state.ok && <p className="text-sm text-destructive sm:col-span-2">{state.error}</p>}
      <div className="flex justify-end sm:col-span-2">
        <Button type="submit" variant="outline" disabled={pending}>{pending ? "Saving…" : "Save details"}</Button>
      </div>
    </form>
  );
}
