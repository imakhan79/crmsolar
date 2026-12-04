"use client";

import { useActionState, useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { saveAccount } from "@/lib/actions/accounts";
import { ACCOUNT_KINDS, BRANCHES } from "@/lib/constants";
import type { Account, ActionResult, Brand } from "@/lib/types";
import { toastResult } from "@/components/app/toast-result";
import { NativeSelect } from "@/components/app/native-select";
import { Field } from "@/components/app/field";
import { BrandSelect } from "@/components/app/brand";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

/** New or edit trade account. */
export function AccountDialog({
  account,
  isSuperAdmin,
  defaultBranchId,
  defaultBrand = "ae_solar",
  hasOrders,
}: {
  account?: Account;
  isSuperAdmin: boolean;
  defaultBranchId: number | null;
  defaultBrand?: Brand;
  /** Company is fixed once an account has orders. */
  hasOrders?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(async (prev, fd) => {
    const res = await saveAccount(prev, fd);
    toastResult(res);
    if (res.ok) setOpen(false);
    return res;
  }, null);
  const p = account ? `acc-${account.id}` : "acc-new";

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {account ? (
        <DialogTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`Edit ${account.name}`} />}>
          <Pencil />
        </DialogTrigger>
      ) : (
        <DialogTrigger render={<Button />}>
          <Plus /> New account
        </DialogTrigger>
      )}
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{account ? `Edit ${account.name}` : "New trade account"}</DialogTitle>
          <DialogDescription>Dealers, installers, EPC firms and end customers who buy equipment.</DialogDescription>
        </DialogHeader>
        <form action={action} className="grid gap-3 sm:grid-cols-2">
          {account && <input type="hidden" name="id" value={account.id} />}
          <Field label="Company *" htmlFor={`${p}-brand`}>
            {hasOrders && <input type="hidden" name="brand" value={account!.brand} />}
            <BrandSelect id={`${p}-brand`} defaultValue={account?.brand ?? defaultBrand} disabled={hasOrders} />
          </Field>
          {!account && isSuperAdmin ? (
            <Field label="Branch *" htmlFor={`${p}-branch`}>
              <NativeSelect id={`${p}-branch`} name="branch_id" defaultValue={defaultBranchId ?? 1}>
                {BRANCHES.map((b) => (
                  <option key={b.id} value={b.id}>{b.city}</option>
                ))}
              </NativeSelect>
            </Field>
          ) : (
            <div className="hidden sm:block" />
          )}
          <Field label="Account name *" htmlFor={`${p}-name`}>
            <Input id={`${p}-name`} name="name" required defaultValue={account?.name} placeholder="e.g. Sunrise Solar Traders" />
          </Field>
          <Field label="Type *" htmlFor={`${p}-kind`}>
            <NativeSelect id={`${p}-kind`} name="kind" defaultValue={account?.kind ?? "dealer"}>
              {ACCOUNT_KINDS.map((k) => (
                <option key={k.value} value={k.value}>{k.label}</option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Contact person" htmlFor={`${p}-contact`}>
            <Input id={`${p}-contact`} name="contact_person" defaultValue={account?.contact_person ?? ""} />
          </Field>
          <Field label="Phone" htmlFor={`${p}-phone`}>
            <Input id={`${p}-phone`} name="phone" inputMode="tel" defaultValue={account?.phone ?? ""} placeholder="+92 300 1234567" />
          </Field>
          <Field label="Email" htmlFor={`${p}-email`}>
            <Input id={`${p}-email`} name="email" type="email" defaultValue={account?.email ?? ""} />
          </Field>
          <Field label="City" htmlFor={`${p}-city`}>
            <Input id={`${p}-city`} name="city" defaultValue={account?.city ?? ""} />
          </Field>
          <Field label="Address" htmlFor={`${p}-address`} className="sm:col-span-2">
            <Input id={`${p}-address`} name="address" defaultValue={account?.address ?? ""} />
          </Field>
          <Field label="NTN" htmlFor={`${p}-ntn`}>
            <Input id={`${p}-ntn`} name="ntn" defaultValue={account?.ntn ?? ""} className="font-mono" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Credit days" htmlFor={`${p}-days`}>
              <Input id={`${p}-days`} name="credit_days" type="number" min={0} max={365} step={1} defaultValue={account?.credit_days ?? 0} />
            </Field>
            <Field label="Credit limit (PKR)" htmlFor={`${p}-limit`}>
              <Input id={`${p}-limit`} name="credit_limit_pkr" type="number" min={0} step={1000} defaultValue={account?.credit_limit_pkr ?? 0} />
            </Field>
          </div>
          <Field label="Notes" htmlFor={`${p}-notes`} className="sm:col-span-2">
            <Textarea id={`${p}-notes`} name="notes" rows={2} defaultValue={account?.notes ?? ""} />
          </Field>
          {state && !state.ok && <p className="text-sm text-destructive sm:col-span-2">{state.error}</p>}
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={pending}>{pending ? "Saving…" : account ? "Save" : "Create account"}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
