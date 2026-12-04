"use client";

import { useActionState, useState } from "react";
import { ArrowLeftRight, PackagePlus, SlidersHorizontal } from "lucide-react";
import { recordStock, transferStock } from "@/lib/actions/stock";
import { BRANCHES, EQUIPMENT_TYPES } from "@/lib/constants";
import type { ActionResult, EquipmentType } from "@/lib/types";
import { toastResult } from "@/components/app/toast-result";
import { NativeSelect } from "@/components/app/native-select";
import { Field } from "@/components/app/field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

export type StockItemOption = { id: string; type: EquipmentType; label: string };

function ItemSelect({ id, items }: { id: string; items: StockItemOption[] }) {
  return (
    <NativeSelect id={id} name="equipment_id" required defaultValue="">
      <option value="" disabled>Choose an item…</option>
      {EQUIPMENT_TYPES.map((t) => {
        const group = items.filter((i) => i.type === t.value);
        return group.length ? (
          <optgroup key={t.value} label={t.plural}>
            {group.map((i) => (
              <option key={i.id} value={i.id}>{i.label}</option>
            ))}
          </optgroup>
        ) : null;
      })}
    </NativeSelect>
  );
}

function BranchSelect({ id, name, defaultValue }: { id: string; name: string; defaultValue: number }) {
  return (
    <NativeSelect id={id} name={name} defaultValue={defaultValue}>
      {BRANCHES.map((b) => (
        <option key={b.id} value={b.id}>{b.city}</option>
      ))}
    </NativeSelect>
  );
}

function useDialogAction(fn: (prev: ActionResult | null, fd: FormData) => Promise<ActionResult>) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(async (prev, fd) => {
    const res = await fn(prev, fd);
    toastResult(res);
    if (res.ok) setOpen(false);
    return res;
  }, null);
  return { open, setOpen, state, action, pending };
}

/** Goods received (kind=receipt) or a count correction (kind=adjustment). */
export function StockMoveDialog({
  kind,
  items,
  isSuperAdmin,
  defaultBranchId,
}: {
  kind: "receipt" | "adjustment";
  items: StockItemOption[];
  isSuperAdmin: boolean;
  defaultBranchId: number;
}) {
  const { open, setOpen, state, action, pending } = useDialogAction(recordStock);
  const receipt = kind === "receipt";
  const p = `stock-${kind}`;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button variant={receipt ? "default" : "outline"} />}>
        {receipt ? <PackagePlus /> : <SlidersHorizontal />} {receipt ? "Receive stock" : "Adjust"}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{receipt ? "Receive stock" : "Adjust stock count"}</DialogTitle>
          <DialogDescription>
            {receipt ? "Goods arriving at a branch from Huawei or a supplier." : "Correct the count after a stock-take, damage or loss. Use a minus sign to reduce."}
          </DialogDescription>
        </DialogHeader>
        <form action={action} className="grid gap-3">
          <input type="hidden" name="kind" value={kind} />
          {isSuperAdmin && (
            <Field label="Branch" htmlFor={`${p}-branch`}>
              <BranchSelect id={`${p}-branch`} name="branch_id" defaultValue={defaultBranchId} />
            </Field>
          )}
          <Field label="Item *" htmlFor={`${p}-item`}>
            <ItemSelect id={`${p}-item`} items={items} />
          </Field>
          <Field label={receipt ? "Quantity received *" : "Change (+ or −) *"} htmlFor={`${p}-qty`}>
            <Input id={`${p}-qty`} name="qty" type="number" step={1} min={receipt ? 1 : undefined} required />
          </Field>
          <Field label={receipt ? "Reference (GRN, invoice, container)" : "Reason *"} htmlFor={`${p}-note`}>
            <Input id={`${p}-note`} name="note" required={!receipt} maxLength={500} />
          </Field>
          {state && !state.ok && <p className="text-sm text-destructive">{state.error}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={pending}>{pending ? "Saving…" : receipt ? "Receive" : "Adjust"}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Move units between branches (both legs recorded together). */
export function TransferDialog({
  items,
  isSuperAdmin,
  defaultBranchId,
}: {
  items: StockItemOption[];
  isSuperAdmin: boolean;
  defaultBranchId: number;
}) {
  const { open, setOpen, state, action, pending } = useDialogAction(transferStock);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button variant="outline" />}>
        <ArrowLeftRight /> Transfer
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Transfer between branches</DialogTitle>
          <DialogDescription>Takes the units out of one branch and adds them to the other.</DialogDescription>
        </DialogHeader>
        <form action={action} className="grid gap-3 sm:grid-cols-2">
          {isSuperAdmin ? (
            <Field label="From" htmlFor="transfer-from">
              <BranchSelect id="transfer-from" name="from_branch" defaultValue={defaultBranchId} />
            </Field>
          ) : (
            <Field label="From" htmlFor="transfer-from">
              <Input id="transfer-from" value={BRANCHES.find((b) => b.id === defaultBranchId)?.city ?? ""} disabled />
            </Field>
          )}
          <Field label="To *" htmlFor="transfer-to">
            <BranchSelect id="transfer-to" name="to_branch" defaultValue={defaultBranchId === 1 ? 2 : 1} />
          </Field>
          <Field label="Item *" htmlFor="transfer-item" className="sm:col-span-2">
            <ItemSelect id="transfer-item" items={items} />
          </Field>
          <Field label="Quantity *" htmlFor="transfer-qty">
            <Input id="transfer-qty" name="qty" type="number" min={1} step={1} required />
          </Field>
          <Field label="Note" htmlFor="transfer-note">
            <Input id="transfer-note" name="note" maxLength={500} placeholder="e.g. Courier / vehicle" />
          </Field>
          {state && !state.ok && <p className="text-sm text-destructive sm:col-span-2">{state.error}</p>}
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={pending}>{pending ? "Moving…" : "Transfer"}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
