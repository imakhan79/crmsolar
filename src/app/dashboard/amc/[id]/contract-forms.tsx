"use client";

import { useActionState, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Ban, Trash2 } from "lucide-react";
import { cancelAmc, deleteAmc, updateAmc } from "@/lib/actions/amc";
import type { ActionResult, AmcContract } from "@/lib/types";
import { toastResult } from "@/components/app/toast-result";
import { Field } from "@/components/app/field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

/** Contact details, fee (and when it was received) and scope. */
export function ContractForm({ contract: c, editable, today }: { contract: AmcContract; editable: boolean; today: string }) {
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(async (prev, fd) => {
    const res = await updateAmc(prev, fd);
    toastResult(res);
    return res;
  }, null);
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-2">
      <input type="hidden" name="id" value={c.id} />
      <Field label="Customer name *" htmlFor="amc-name">
        <Input id="amc-name" name="customer_name" required maxLength={200} defaultValue={c.customer_name} disabled={!editable} />
      </Field>
      <Field label="Phone" htmlFor="amc-phone">
        <Input id="amc-phone" name="phone" inputMode="tel" maxLength={50} defaultValue={c.phone ?? ""} disabled={!editable} />
      </Field>
      <Field label="Site address" htmlFor="amc-address" className="sm:col-span-2">
        <Input id="amc-address" name="site_address" maxLength={500} defaultValue={c.site_address ?? ""} disabled={!editable} />
      </Field>
      <Field label="Fee for the term (PKR)" htmlFor="amc-fee">
        <Input id="amc-fee" name="fee_pkr" type="number" min={0} step={500} defaultValue={c.fee_pkr} disabled={!editable} />
      </Field>
      <Field label="Fee received on" htmlFor="amc-fee-on">
        <Input id="amc-fee-on" name="fee_received_on" type="date" max={today} defaultValue={c.fee_received_on ?? ""} disabled={!editable} />
      </Field>
      <Field label="Fee reference" htmlFor="amc-fee-ref" className="sm:col-span-2">
        <Input id="amc-fee-ref" name="fee_reference" maxLength={200} defaultValue={c.fee_reference ?? ""} placeholder="Cheque no., transaction ID" disabled={!editable} />
      </Field>
      <Field label="What is covered" htmlFor="amc-scope" className="sm:col-span-2">
        <Textarea id="amc-scope" name="scope" rows={3} maxLength={2000} defaultValue={c.scope ?? ""} disabled={!editable} />
      </Field>
      {state && !state.ok && <p className="text-sm text-destructive sm:col-span-2">{state.error}</p>}
      {editable && (
        <div className="flex justify-end sm:col-span-2">
          <Button type="submit" variant="outline" disabled={pending}>{pending ? "Saving…" : "Save contract"}</Button>
        </div>
      )}
    </form>
  );
}

/** Cancel (keeps the record, skips remaining visits) and delete (mistakes, managers). */
export function ContractActions({ id, canCancel, canDelete }: { id: string; canCancel: boolean; canDelete: boolean }) {
  const router = useRouter();
  const [dialog, setDialog] = useState<"cancel" | "delete" | null>(null);
  const [reason, setReason] = useState("");
  const [pending, startTransition] = useTransition();
  return (
    <>
      {canCancel && (
        <Button variant="ghost" onClick={() => setDialog("cancel")} disabled={pending}>
          <Ban /> Cancel contract
        </Button>
      )}
      {canDelete && (
        <Button variant="ghost" size="icon" aria-label="Delete contract" title="Delete a contract entered by mistake" onClick={() => setDialog("delete")} disabled={pending}>
          <Trash2 />
        </Button>
      )}
      <Dialog open={dialog === "cancel"} onOpenChange={(o) => setDialog(o ? "cancel" : null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cancel this contract?</DialogTitle>
            <DialogDescription>It is kept for the record. Visits still scheduled are marked skipped. This cannot be undone.</DialogDescription>
          </DialogHeader>
          <Field label="Reason *" htmlFor="amc-cancel-reason">
            <Textarea id="amc-cancel-reason" rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Customer sold the house, switched provider" />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setDialog(null)}>Keep contract</Button>
            <Button
              variant="destructive"
              disabled={pending || !reason.trim()}
              onClick={() =>
                startTransition(async () => {
                  const res = await cancelAmc(id, reason);
                  toastResult(res);
                  if (res.ok) setDialog(null);
                })
              }
            >
              Cancel contract
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={dialog === "delete"} onOpenChange={(o) => setDialog(o ? "delete" : null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete this contract?</DialogTitle>
            <DialogDescription>For a contract entered by mistake. It and its visits disappear. This cannot be undone.</DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setDialog(null)}>Keep</Button>
            <Button
              variant="destructive"
              disabled={pending}
              onClick={() =>
                startTransition(async () => {
                  const res = await deleteAmc(id);
                  toastResult(res);
                  if (res.ok) router.push("/dashboard/amc?view=contracts");
                })
              }
            >
              Delete
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
