"use client";

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Plus } from "lucide-react";
import { createOrder } from "@/lib/actions/orders";
import type { ActionResult } from "@/lib/types";
import { toastResult } from "@/components/app/toast-result";
import { NativeSelect } from "@/components/app/native-select";
import { Field } from "@/components/app/field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";

export function NewOrderDialog({
  accounts,
  defaultAccountId,
}: {
  accounts: { id: string; label: string }[];
  defaultAccountId?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(async (prev, fd) => {
    const res = await createOrder(prev, fd);
    toastResult(res);
    if (res.ok && res.id) {
      setOpen(false);
      router.push(`/dashboard/orders/${res.id}`);
    }
    return res;
  }, null);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button />}>
        <Plus /> New order
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New sales quotation</DialogTitle>
          <DialogDescription>Pick the buyer; you add items and prices on the next screen.</DialogDescription>
        </DialogHeader>
        {accounts.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No active accounts yet.{" "}
            <Link href="/dashboard/accounts" className="font-medium text-primary hover:underline">Add a dealer or customer</Link> first.
          </p>
        ) : (
          <form action={action} className="grid gap-3">
            <Field label="Account *" htmlFor="order-account">
              <NativeSelect id="order-account" name="account_id" required defaultValue={defaultAccountId ?? ""}>
                <option value="" disabled>Select a dealer or customer</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>{a.label}</option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Notes" htmlFor="order-notes">
              <Textarea id="order-notes" name="notes" rows={2} placeholder="Delivery address, PO number…" />
            </Field>
            {state && !state.ok && <p className="text-sm text-destructive">{state.error}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={pending}>{pending ? "Creating…" : "Create quotation"}</Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
