"use client";

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Plus } from "lucide-react";
import { createPurchaseOrder } from "@/lib/actions/purchasing";
import { BRANCHES } from "@/lib/constants";
import type { ActionResult } from "@/lib/types";
import { toastResult } from "@/components/app/toast-result";
import { NativeSelect } from "@/components/app/native-select";
import { Field } from "@/components/app/field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

export function NewPoDialog({
  suppliers,
  isSuperAdmin,
  defaultBranchId,
  defaultSupplierId,
}: {
  suppliers: { id: string; name: string }[];
  isSuperAdmin: boolean;
  defaultBranchId: number;
  defaultSupplierId?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(async (prev, fd) => {
    const res = await createPurchaseOrder(prev, fd);
    toastResult(res);
    if (res.ok && res.id) {
      setOpen(false);
      router.push(`/dashboard/purchasing/${res.id}`);
    }
    return res;
  }, null);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button />}>
        <Plus /> New PO
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New purchase order</DialogTitle>
          <DialogDescription>Pick the supplier and where the goods arrive; you add items and costs on the next screen.</DialogDescription>
        </DialogHeader>
        {suppliers.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No active suppliers yet.{" "}
            <Link href="/dashboard/purchasing/suppliers" className="font-medium text-primary hover:underline">Add a supplier</Link> first.
          </p>
        ) : (
          <form action={action} className="grid gap-3 sm:grid-cols-2">
            <Field label="Supplier *" htmlFor="po-supplier" className="sm:col-span-2">
              <NativeSelect id="po-supplier" name="supplier_id" required defaultValue={defaultSupplierId ?? ""}>
                <option value="" disabled>Select a supplier</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </NativeSelect>
            </Field>
            {isSuperAdmin && (
              <Field label="Receiving branch *" htmlFor="po-branch">
                <NativeSelect id="po-branch" name="branch_id" defaultValue={defaultBranchId}>
                  {BRANCHES.map((b) => (
                    <option key={b.id} value={b.id}>{b.city}</option>
                  ))}
                </NativeSelect>
              </Field>
            )}
            <Field label="Expected delivery" htmlFor="po-expected">
              <Input id="po-expected" name="expected_on" type="date" />
            </Field>
            <Field label="Notes" htmlFor="po-notes" className="sm:col-span-2">
              <Textarea id="po-notes" name="notes" rows={2} placeholder="Shipment, payment terms, delivery instructions…" />
            </Field>
            {state && !state.ok && <p className="text-sm text-destructive sm:col-span-2">{state.error}</p>}
            <div className="flex justify-end gap-2 sm:col-span-2">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={pending}>{pending ? "Creating…" : "Create draft"}</Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
