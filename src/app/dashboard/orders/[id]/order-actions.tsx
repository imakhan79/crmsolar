"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Ban, CheckCircle2, PackageCheck, Printer, RotateCcw, Trash2, Truck } from "lucide-react";
import { deleteOrder, recordPayment, setOrderStatus } from "@/lib/actions/orders";
import { formatPKR } from "@/lib/format";
import type { OrderStatus } from "@/lib/types";
import { toastResult } from "@/components/app/toast-result";
import { Field } from "@/components/app/field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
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

/** Total received so far on a confirmed or later order. */
export function PaymentForm({ id, total, paid, canEdit }: { id: string; total: number; paid: number; canEdit: boolean }) {
  const [value, setValue] = useState(String(paid));
  const [pending, startTransition] = useTransition();
  const balance = total - paid;
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-2 text-sm">
        <div>
          <div className="text-xs text-muted-foreground">Total</div>
          <div className="font-semibold tabular-nums">{formatPKR(total)}</div>
        </div>
        <div>
          <div className="text-xs text-muted-foreground">Received</div>
          <div className="font-semibold tabular-nums">{formatPKR(paid)}</div>
        </div>
        <div>
          <div className="text-xs text-muted-foreground">Balance</div>
          <div className={balance > 0 ? "font-semibold tabular-nums text-primary" : "font-semibold tabular-nums"}>{formatPKR(balance)}</div>
        </div>
      </div>
      {canEdit && (
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            startTransition(async () => toastResult(await recordPayment(id, Number(value))));
          }}
        >
          <Field label="Total received to date (PKR)" htmlFor="paid" className="flex-1">
            <Input id="paid" type="number" min={0} max={total} step={1} value={value} onChange={(e) => setValue(e.target.value)} />
          </Field>
          <Button type="button" variant="outline" onClick={() => setValue(String(total))} disabled={pending}>
            Full
          </Button>
          <Button type="submit" disabled={pending || value === "" || Number(value) === paid}>
            Save
          </Button>
        </form>
      )}
    </div>
  );
}
