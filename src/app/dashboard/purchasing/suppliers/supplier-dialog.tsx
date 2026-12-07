"use client";

import { useActionState, useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { saveSupplier } from "@/lib/actions/purchasing";
import type { ActionResult, Supplier } from "@/lib/types";
import { toastResult } from "@/components/app/toast-result";
import { Field } from "@/components/app/field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

/** New or edit supplier. */
export function SupplierDialog({ supplier }: { supplier?: Supplier }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(async (prev, fd) => {
    const res = await saveSupplier(prev, fd);
    toastResult(res);
    if (res.ok) setOpen(false);
    return res;
  }, null);
  const p = supplier ? `sup-${supplier.id}` : "sup-new";

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {supplier ? (
        <DialogTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`Edit ${supplier.name}`} />}>
          <Pencil />
        </DialogTrigger>
      ) : (
        <DialogTrigger render={<Button />}>
          <Plus /> New supplier
        </DialogTrigger>
      )}
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{supplier ? `Edit ${supplier.name}` : "New supplier"}</DialogTitle>
          <DialogDescription>Distributors and manufacturers you buy stock from. Shared by every branch.</DialogDescription>
        </DialogHeader>
        <form action={action} className="grid gap-3 sm:grid-cols-2">
          {supplier && <input type="hidden" name="id" value={supplier.id} />}
          <Field label="Supplier name *" htmlFor={`${p}-name`} className="sm:col-span-2">
            <Input id={`${p}-name`} name="name" required maxLength={200} defaultValue={supplier?.name} placeholder="e.g. Huawei Technologies Pakistan" />
          </Field>
          <Field label="Contact person" htmlFor={`${p}-contact`}>
            <Input id={`${p}-contact`} name="contact_person" maxLength={200} defaultValue={supplier?.contact_person ?? ""} />
          </Field>
          <Field label="Phone" htmlFor={`${p}-phone`}>
            <Input id={`${p}-phone`} name="phone" inputMode="tel" maxLength={50} defaultValue={supplier?.phone ?? ""} />
          </Field>
          <Field label="Email" htmlFor={`${p}-email`}>
            <Input id={`${p}-email`} name="email" type="email" maxLength={200} defaultValue={supplier?.email ?? ""} />
          </Field>
          <Field label="NTN" htmlFor={`${p}-ntn`}>
            <Input id={`${p}-ntn`} name="ntn" maxLength={50} defaultValue={supplier?.ntn ?? ""} className="font-mono" />
          </Field>
          <Field label="Address" htmlFor={`${p}-address`} className="sm:col-span-2">
            <Input id={`${p}-address`} name="address" maxLength={500} defaultValue={supplier?.address ?? ""} />
          </Field>
          <Field label="Notes" htmlFor={`${p}-notes`} className="sm:col-span-2">
            <Textarea id={`${p}-notes`} name="notes" rows={2} maxLength={2000} defaultValue={supplier?.notes ?? ""} placeholder="Payment terms, bank details, lead times…" />
          </Field>
          {state && !state.ok && <p className="text-sm text-destructive sm:col-span-2">{state.error}</p>}
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={pending}>{pending ? "Saving…" : supplier ? "Save" : "Add supplier"}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
