"use client";

import { useActionState, useState } from "react";
import { Plus } from "lucide-react";
import { createLead } from "@/lib/actions/leads";
import { BRANCHES } from "@/lib/constants";
import type { ActionResult, Brand } from "@/lib/types";
import { toastResult } from "@/components/app/toast-result";
import { NativeSelect } from "@/components/app/native-select";
import { Field } from "@/components/app/field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { LeadFormFields } from "./lead-form-fields";

export function NewLeadDialog({
  isSuperAdmin,
  defaultBranchId,
  defaultBrand,
}: {
  isSuperAdmin: boolean;
  defaultBranchId: number | null;
  /** Pre-selected company: the one the board is filtered to, if any. */
  defaultBrand?: Brand;
}) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(async (prev, fd) => {
    const res = await createLead(prev, fd);
    toastResult(res);
    if (res.ok) setOpen(false);
    return res;
  }, null);
  const [branchId, setBranchId] = useState(defaultBranchId ?? 1);
  const defaultDisco = BRANCHES.find((b) => b.id === branchId)?.disco ?? "LESCO";

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button />}>
        <Plus /> New lead
      </DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>New inquiry</DialogTitle>
          <DialogDescription>Choose the company, then capture the customer, DISCO and 14-digit bill reference.</DialogDescription>
        </DialogHeader>
        <form action={action} className="grid gap-3 sm:grid-cols-2">
          {isSuperAdmin && (
            <Field label="Branch" htmlFor="branch_id">
              <NativeSelect id="branch_id" name="branch_id" value={branchId} onChange={(e) => setBranchId(Number(e.target.value))}>
                {BRANCHES.map((b) => (
                  <option key={b.id} value={b.id}>{b.city}</option>
                ))}
              </NativeSelect>
            </Field>
          )}
          <LeadFormFields defaultDisco={defaultDisco} defaultBrand={defaultBrand} idPrefix="new-lead" />
          {state && !state.ok && <p className="text-sm text-destructive sm:col-span-2">{state.error}</p>}
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Create lead"}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
