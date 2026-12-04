"use client";

import { useActionState, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { convertLeadToAccount, updateLead, updateLeadStage } from "@/lib/actions/leads";
import { ACCOUNT_KINDS, brandName } from "@/lib/constants";
import { NativeSelect } from "@/components/app/native-select";
import type { ActionResult, Lead } from "@/lib/types";
import { toastResult } from "@/components/app/toast-result";
import { Field } from "@/components/app/field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { LeadFormFields } from "./lead-form-fields";

export function EditLeadDialog({ lead, onClose }: { lead: Lead | null; onClose: () => void }) {
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(async (prev, fd) => {
    const res = await updateLead(prev, fd);
    toastResult(res);
    if (res.ok) onClose();
    return res;
  }, null);

  return (
    <Dialog open={!!lead} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Edit lead</DialogTitle>
          <DialogDescription>{lead?.customer_name}</DialogDescription>
        </DialogHeader>
        {lead && (
          <form action={action} className="grid gap-3 sm:grid-cols-2" key={lead.id}>
            <input type="hidden" name="id" value={lead.id} />
            <LeadFormFields lead={lead} defaultDisco={lead.disco} idPrefix="edit-lead" />
            <Field label="Estimated value (PKR)" htmlFor="edit-lead-estimated_value_pkr">
              <Input
                id="edit-lead-estimated_value_pkr"
                name="estimated_value_pkr"
                type="number"
                min={0}
                step={1000}
                defaultValue={lead.estimated_value_pkr ?? ""}
              />
            </Field>
            {state && !state.ok && <p className="text-sm text-destructive sm:col-span-2">{state.error}</p>}
            <div className="flex justify-end gap-2 sm:col-span-2">
              <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
              <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save changes"}</Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Moving a lead to Lost always records why. */
export function LostReasonDialog({
  lead,
  onClose,
  onDone,
}: {
  lead: Pick<Lead, "id" | "customer_name"> | null;
  onClose: () => void;
  onDone: (ok: boolean) => void;
}) {
  const [reason, setReason] = useState("");
  const [pending, startTransition] = useTransition();
  const submit = () =>
    startTransition(async () => {
      const res = await updateLeadStage(lead!.id, "lost", reason);
      toastResult(res.ok ? { ok: true, message: "Marked as lost" } : res);
      if (res.ok) {
        setReason("");
        onDone(true);
      }
    });

  return (
    <Dialog open={!!lead} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Mark as lost</DialogTitle>
          <DialogDescription>Why was {lead?.customer_name} lost? This helps the team improve conversion.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (reason.trim()) submit();
          }}
        >
          <Field label="Reason *" htmlFor="lost_reason">
            <Textarea
              id="lost_reason"
              rows={3}
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Chose a cheaper competitor, budget postponed, net metering not approved"
            />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" variant="destructive" disabled={pending || !reason.trim()}>
              {pending ? "Saving…" : "Mark lost"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Turns a lead into a trade account (dealer, installer…); the lead is marked won. */
export function ConvertLeadDialog({ lead, onClose }: { lead: Lead | null; onClose: () => void }) {
  const router = useRouter();
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(async (prev, fd) => {
    const res = await convertLeadToAccount(prev, fd);
    toastResult(res);
    if (res.ok && res.id) {
      onClose();
      // Straight to the account's orders, where "New order" is pre-filled with it.
      router.push(`/dashboard/orders?account=${res.id}`);
    }
    return res;
  }, null);

  return (
    <Dialog open={!!lead} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Convert to dealer account</DialogTitle>
          <DialogDescription>
            Creates a {lead ? brandName(lead.brand) : ""} trade account from this lead (phone, email, city, address, owner) and marks
            the lead won.
          </DialogDescription>
        </DialogHeader>
        {lead && (
          <form action={action} className="grid gap-3" key={lead.id}>
            <input type="hidden" name="lead_id" value={lead.id} />
            <Field label="Account name *" htmlFor="convert-name">
              <Input id="convert-name" name="name" required defaultValue={lead.customer_name} placeholder="Business name, e.g. Sunrise Solar Traders" />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Contact person" htmlFor="convert-contact">
                <Input id="convert-contact" name="contact_person" defaultValue={lead.customer_name} />
              </Field>
              <Field label="Type *" htmlFor="convert-kind">
                <NativeSelect id="convert-kind" name="kind" defaultValue="dealer">
                  {ACCOUNT_KINDS.map((k) => (
                    <option key={k.value} value={k.value}>{k.label}</option>
                  ))}
                </NativeSelect>
              </Field>
            </div>
            {state && !state.ok && <p className="text-sm text-destructive">{state.error}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
              <Button type="submit" disabled={pending}>{pending ? "Converting…" : "Convert & start order"}</Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
