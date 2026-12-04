"use client";

import { useActionState, useMemo, useState, useTransition } from "react";
import { Plus, Trash2 } from "lucide-react";
import { addOrderItem, removeOrderItem, updateOrderItem, updateOrderTerms } from "@/lib/actions/orders";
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

export type CatalogOption = { id: string; type: EquipmentType; label: string; price: number };
export type LineRow = { id: string; equipment_id: string; label: string; spec: string; qty: number; unit_price_pkr: number };

/** Quotation editor: add catalog items, change quantity and price, remove lines. */
export function OrderLinesEditor({
  orderId,
  lines,
  catalog,
  stock,
}: {
  orderId: string;
  lines: LineRow[];
  catalog: CatalogOption[];
  /** On-hand quantity at the order's branch, by catalog item. */
  stock: Record<string, number>;
}) {
  const [pending, startTransition] = useTransition();
  const [itemId, setItemId] = useState("");
  const [qty, setQty] = useState("1");
  const [price, setPrice] = useState("");
  const byType = useMemo(
    () => EQUIPMENT_TYPES.map((t) => ({ ...t, items: catalog.filter((c) => c.type === t.value) })).filter((g) => g.items.length),
    [catalog]
  );
  const selected = catalog.find((c) => c.id === itemId);

  function add() {
    if (!itemId) return;
    startTransition(async () => {
      const res = await addOrderItem(orderId, itemId, Number(qty), price === "" ? null : Number(price));
      toastResult(res);
      if (res.ok) {
        setItemId("");
        setQty("1");
        setPrice("");
      }
    });
  }

  return (
    <Card className="print:hidden">
      <CardHeader>
        <CardTitle>Items</CardTitle>
        <CardDescription>Prices default to the catalog and can be changed per order (dealer pricing).</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Item</TableHead>
                <TableHead className="w-24 text-right">In stock</TableHead>
                <TableHead className="w-24">Qty</TableHead>
                <TableHead className="w-36">Unit price</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead className="w-10" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {lines.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} className="py-6 text-center text-muted-foreground">No items yet. Add the first one below.</TableCell>
                </TableRow>
              )}
              {lines.map((l) => (
                <LineEditor key={`${l.id}-${l.qty}-${l.unit_price_pkr}`} orderId={orderId} line={l} onHand={stock[l.equipment_id] ?? 0} />
              ))}
            </TableBody>
          </Table>
        </div>

        <div className="grid gap-2 rounded-lg border border-dashed p-3 sm:grid-cols-[1fr_6rem_9rem_auto] sm:items-end">
          <Field label="Add item" htmlFor="add-item">
            <NativeSelect
              id="add-item"
              value={itemId}
              onChange={(e) => {
                setItemId(e.target.value);
                setPrice("");
              }}
            >
              <option value="">Choose from the catalog…</option>
              {byType.map((g) => (
                <optgroup key={g.value} label={g.plural}>
                  {g.items.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label} · {c.price > 0 ? formatPKR(c.price) : "no price set"} · {stock[c.id] ?? 0} in stock
                    </option>
                  ))}
                </optgroup>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Qty" htmlFor="add-qty">
            <Input id="add-qty" type="number" min={1} step={1} value={qty} onChange={(e) => setQty(e.target.value)} />
          </Field>
          <Field label="Unit price" htmlFor="add-price">
            <Input
              id="add-price"
              type="number"
              min={0}
              step={1}
              value={price}
              placeholder={selected ? String(selected.price) : ""}
              onChange={(e) => setPrice(e.target.value)}
            />
          </Field>
          <Button onClick={add} disabled={pending || !itemId || Number(qty) < 1}>
            <Plus /> Add
          </Button>
        </div>
        {selected && selected.price <= 0 && price === "" && (
          <p className="text-xs text-amber-700">This item has no catalog price yet: enter the unit price for this order.</p>
        )}
      </CardContent>
    </Card>
  );
}

function LineEditor({ orderId, line, onHand }: { orderId: string; line: LineRow; onHand: number }) {
  const [qty, setQty] = useState(String(line.qty));
  const [price, setPrice] = useState(String(line.unit_price_pkr));
  const [pending, startTransition] = useTransition();
  const dirty = Number(qty) !== line.qty || Number(price) !== line.unit_price_pkr;
  const save = () =>
    dirty &&
    startTransition(async () => {
      const res = await updateOrderItem(orderId, line.id, Number(qty), Number(price));
      if (!res.ok) toastResult(res);
    });

  return (
    <TableRow>
      <TableCell>
        <div className="font-medium">{line.label}</div>
        <div className="text-xs text-muted-foreground">{line.spec}</div>
      </TableCell>
      <TableCell className={onHand < Number(qty) ? "text-right font-semibold tabular-nums text-primary" : "text-right tabular-nums"}>
        {formatNumber(onHand)}
      </TableCell>
      <TableCell>
        <Input
          aria-label={`Quantity of ${line.label}`}
          type="number"
          min={1}
          step={1}
          value={qty}
          onChange={(e) => setQty(e.target.value)}
          onBlur={save}
          disabled={pending}
        />
      </TableCell>
      <TableCell>
        <Input
          aria-label={`Unit price of ${line.label}`}
          type="number"
          min={0}
          step={1}
          value={price}
          onChange={(e) => setPrice(e.target.value)}
          onBlur={save}
          disabled={pending}
          className={Number(price) <= 0 ? "border-amber-400" : undefined}
        />
      </TableCell>
      <TableCell className="text-right tabular-nums">{formatPKR(Number(qty) * Number(price))}</TableCell>
      <TableCell>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Remove ${line.label}`}
          disabled={pending}
          onClick={() => startTransition(async () => toastResult(await removeOrderItem(orderId, line.id)))}
        >
          <Trash2 />
        </Button>
      </TableCell>
    </TableRow>
  );
}

/** Discount, validity and notes while the order is a quotation. */
export function OrderTermsForm({
  id,
  discount,
  validUntil,
  notes,
}: {
  id: string;
  discount: number;
  validUntil: string;
  notes: string | null;
}) {
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(async (prev, fd) => {
    const res = await updateOrderTerms(prev, fd);
    toastResult(res);
    return res;
  }, null);
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-2">
      <input type="hidden" name="id" value={id} />
      <Field label="Discount (PKR)" htmlFor="discount">
        <Input id="discount" name="discount_pkr" type="number" min={0} step={1} defaultValue={discount} />
      </Field>
      <Field label="Valid until" htmlFor="valid-until">
        <Input id="valid-until" name="valid_until" type="date" defaultValue={validUntil} />
      </Field>
      <Field label="Notes on the document" htmlFor="order-notes" className="sm:col-span-2">
        <Textarea id="order-notes" name="notes" rows={2} defaultValue={notes ?? ""} placeholder="Delivery address, PO number, special terms…" />
      </Field>
      {state && !state.ok && <p className="text-sm text-destructive sm:col-span-2">{state.error}</p>}
      <div className="flex justify-end sm:col-span-2">
        <Button type="submit" variant="outline" disabled={pending}>{pending ? "Saving…" : "Save terms"}</Button>
      </div>
    </form>
  );
}
