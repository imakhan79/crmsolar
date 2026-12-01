"use client";

import { useActionState, useState } from "react";
import { Plus } from "lucide-react";
import { createLead } from "@/lib/actions/leads";
import { BRANCHES, CONNECTION_TYPES, DISCOS } from "@/lib/constants";
import type { ActionResult } from "@/lib/types";
import { toastResult } from "@/components/app/toast-result";
import { NativeSelect } from "@/components/app/native-select";
import { Field } from "@/components/app/field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

export function NewLeadDialog({ isSuperAdmin, defaultBranchId }: { isSuperAdmin: boolean; defaultBranchId: number | null }) {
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
          <DialogTitle>New solar inquiry</DialogTitle>
          <DialogDescription>Capture the customer, DISCO and 14-digit bill reference.</DialogDescription>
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
          <Field label="Customer name *" htmlFor="customer_name">
            <Input id="customer_name" name="customer_name" required placeholder="e.g. Muhammad Ali" />
          </Field>
          <Field label="Phone *" htmlFor="phone">
            <Input id="phone" name="phone" required placeholder="+92 300 1234567" inputMode="tel" />
          </Field>
          <Field label="Email" htmlFor="email">
            <Input id="email" name="email" type="email" />
          </Field>
          <Field label="DISCO *" htmlFor="disco">
            <NativeSelect id="disco" name="disco" key={defaultDisco} defaultValue={defaultDisco}>
              {DISCOS.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Utility bill reference (14 digits)" htmlFor="utility_ref">
            <Input
              id="utility_ref"
              name="utility_ref"
              inputMode="numeric"
              pattern="[0-9 ]{14,20}"
              maxLength={20}
              placeholder="04 11234 5678901"
              title="Exactly 14 digits"
              className="font-mono"
            />
          </Field>
          <Field label="Monthly bill (PKR)" htmlFor="monthly_bill_pkr">
            <Input id="monthly_bill_pkr" name="monthly_bill_pkr" type="number" min={0} step={100} placeholder="45000" />
          </Field>
          <Field label="Connection type" htmlFor="connection_type">
            <NativeSelect id="connection_type" name="connection_type" defaultValue="residential">
              {CONNECTION_TYPES.map((c) => (
                <option key={c.value} value={c.value}>{c.label}</option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Sanctioned load (kW)" htmlFor="sanctioned_load_kw">
            <Input id="sanctioned_load_kw" name="sanctioned_load_kw" type="number" min={0} step={0.5} />
          </Field>
          <Field label="Source" htmlFor="source">
            <NativeSelect id="source" name="source" defaultValue="Website">
              {["Website", "Facebook Ads", "Instagram", "Google Ads", "Referral", "Walk-in", "Exhibition", "Phone"].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Site address" htmlFor="address" className="sm:col-span-2">
            <Input id="address" name="address" placeholder="House, street, area, city" />
          </Field>
          <Field label="Notes" htmlFor="notes" className="sm:col-span-2">
            <Textarea id="notes" name="notes" rows={2} />
          </Field>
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
