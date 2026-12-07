"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Ban, CheckCircle2, PackageCheck, Printer, RotateCcw, Trash2, Truck } from "lucide-react";
import { deleteOrder, setOrderStatus } from "@/lib/actions/orders";
import type { OrderStatus } from "@/lib/types";
import { toastResult } from "@/components/app/toast-result";
import { Field } from "@/components/app/field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";

/** Status buttons for the order's next steps, plus print. Dispatch takes stock out of the branch. */
export function OrderActions({
  id,
  status,
  canEdit,
  canDelete,
  shortStock,
}: {
  id: string;
  status: OrderStatus;
  canEdit: boolean;
  canDelete: boolean;
  /** Items without enough stock at the branch (dispatch would fail). */
  shortStock: string[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [dialog, setDialog] = useState<"cancel" | "delete" | null>(null);
  const [reason, setReason] = useState("");
  const go = (s: OrderStatus, r?: string) =>
    startTransition(async () => {
      const res = await setOrderStatus(id, s, r);
      toastResult(res);
      if (res.ok) setDialog(null);
    });

  return (
    <>
      <Button variant="outline" onClick={() => window.print()}>
        <Printer /> Print
      </Button>
      {canEdit && status === "quotation" && (
        <Button onClick={() => go("confirmed")} disabled={pending}>
          <CheckCircle2 /> Confirm order
        </Button>
      )}
      {canEdit && status === "confirmed" && (
        <>
          <Button variant="outline" onClick={() => go("quotation")} disabled={pending} title="Reopen to change items or prices">
            <RotateCcw /> Edit again
          </Button>
          <Button
            onClick={() => go("dispatched")}
            disabled={pending || shortStock.length > 0}
            title={shortStock.length ? `Not enough stock: ${shortStock.join(", ")}` : "Takes the items out of this branch's stock"}
          >
            <Truck /> Dispatch
          </Button>
        </>
      )}
      {canEdit && status === "dispatched" && (
        <Button onClick={() => go("delivered")} disabled={pending}>
          <PackageCheck /> Mark delivered
        </Button>
      )}
      {canEdit && (status === "quotation" || status === "confirmed") && (
        <Button variant="ghost" onClick={() => setDialog("cancel")} disabled={pending}>
          <Ban /> Cancel
        </Button>
      )}
      {canDelete && (status === "quotation" || status === "cancelled") && (
        <Button variant="ghost" size="icon" aria-label="Delete order" onClick={() => setDialog("delete")} disabled={pending}>
          <Trash2 />
        </Button>
      )}

      <Dialog open={dialog === "cancel"} onOpenChange={(o) => setDialog(o ? "cancel" : null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cancel this order?</DialogTitle>
            <DialogDescription>The order is kept for the record. No stock has moved yet.</DialogDescription>
          </DialogHeader>
          <Field label="Reason *" htmlFor="cancel-reason">
            <Textarea id="cancel-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Price not accepted, bought elsewhere" />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setDialog(null)}>Keep order</Button>
            <Button variant="destructive" disabled={pending || !reason.trim()} onClick={() => go("cancelled", reason)}>
              Cancel order
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={dialog === "delete"} onOpenChange={(o) => setDialog(o ? "delete" : null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete this order?</DialogTitle>
            <DialogDescription>It disappears from all lists. This cannot be undone.</DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setDialog(null)}>Keep</Button>
            <Button
              variant="destructive"
              disabled={pending}
              onClick={() =>
                startTransition(async () => {
                  const res = await deleteOrder(id);
                  toastResult(res);
                  if (res.ok) router.push("/dashboard/orders");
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
