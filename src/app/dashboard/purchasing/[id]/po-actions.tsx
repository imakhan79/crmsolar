"use client";

import { useActionState, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Ban, PackageCheck, Printer, RotateCcw, Send, Trash2 } from "lucide-react";
import { deletePurchaseOrder, receivePurchaseOrder, setPoStatus } from "@/lib/actions/purchasing";
import type { ActionResult, PoStatus } from "@/lib/types";
import { toastResult } from "@/components/app/toast-result";
import { Field } from "@/components/app/field";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

/** Status buttons for the PO's next steps, plus print and delete. */
export function PoActions({ id, status, hasLines, anyReceived }: { id: string; status: PoStatus; hasLines: boolean; anyReceived: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [dialog, setDialog] = useState<"cancel" | "close" | "delete" | null>(null);
  const [reason, setReason] = useState("");
  const go = (s: PoStatus, r?: string) =>
    startTransition(async () => {
      const res = await setPoStatus(id, s, r);
      toastResult(res);
      if (res.ok) {
        setDialog(null);
        setReason("");
      }
    });

  const reasonDialog = (kind: "cancel" | "close") => (
    <Dialog open={dialog === kind} onOpenChange={(o) => setDialog(o ? kind : null)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{kind === "cancel" ? "Cancel this purchase order?" : "Close without the rest?"}</DialogTitle>
          <DialogDescription>
            {kind === "cancel"
              ? "The PO is kept for the record. No stock has been received on it."
              : "What has arrived stays in stock; the PO is marked received and nothing more can be booked on it."}
          </DialogDescription>
        </DialogHeader>
        <Field label="Reason *" htmlFor={`po-${kind}-reason`}>
          <Textarea
            id={`po-${kind}-reason`}
            rows={2}
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={kind === "cancel" ? "e.g. Price changed, ordered elsewhere" : "e.g. Supplier out of stock, rest dropped"}
          />
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => setDialog(null)}>Back</Button>
          <Button
            variant={kind === "cancel" ? "destructive" : "default"}
            disabled={pending || !reason.trim()}
            onClick={() => go(kind === "cancel" ? "cancelled" : "received", reason)}
          >
            {kind === "cancel" ? "Cancel PO" : "Close PO"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );

  return (
    <>
      <Button variant="outline" onClick={() => window.print()}>
        <Printer /> Print
      </Button>
      {status === "draft" && (
        <Button onClick={() => go("ordered")} disabled={pending || !hasLines} title={hasLines ? "Locks the items; goods can then be received" : "Add items first"}>
          <Send /> Place order
        </Button>
      )}
      {status === "ordered" && !anyReceived && (
        <Button variant="outline" onClick={() => go("draft")} disabled={pending} title="Reopen to change items or costs">
          <RotateCcw /> Edit again
        </Button>
      )}
      {status === "partially_received" && (
        <Button variant="outline" onClick={() => setDialog("close")} disabled={pending}>
          <PackageCheck /> Close short
        </Button>
      )}
      {(status === "draft" || (status === "ordered" && !anyReceived)) && (
        <Button variant="ghost" onClick={() => setDialog("cancel")} disabled={pending}>
          <Ban /> Cancel
        </Button>
      )}
      {(status === "draft" || status === "cancelled") && (
        <Button variant="ghost" size="icon" aria-label="Delete purchase order" onClick={() => setDialog("delete")} disabled={pending}>
          <Trash2 />
        </Button>
      )}

      {reasonDialog("cancel")}
      {reasonDialog("close")}

      <Dialog open={dialog === "delete"} onOpenChange={(o) => setDialog(o ? "delete" : null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete this purchase order?</DialogTitle>
            <DialogDescription>It disappears from all lists. This cannot be undone.</DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setDialog(null)}>Keep</Button>
            <Button
              variant="destructive"
              disabled={pending}
              onClick={() =>
                startTransition(async () => {
                  const res = await deletePurchaseOrder(id);
                  toastResult(res);
                  if (res.ok) router.push("/dashboard/purchasing");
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

export type ReceivableLine = { id: string; label: string; qty: number; received_qty: number };

/** Goods arriving: how many of each outstanding line came in, plus the GRN / delivery note. */
export function ReceiveForm({ poId, lines }: { poId: string; lines: ReceivableLine[] }) {
  const open = lines.filter((l) => l.received_qty < l.qty);
  const [qty, setQty] = useState<Record<string, string>>({});
  const [, action, saving] = useActionState<ActionResult | null, FormData>(async (prev, fd) => {
    const res = await receivePurchaseOrder(prev, fd);
    toastResult(res);
    if (res.ok) setQty({});
    return res;
  }, null);
  const total = Object.values(qty).reduce((s, v) => s + (Number(v) || 0), 0);
  if (!open.length) return null;

  return (
    <Card className="print:hidden">
      <CardHeader>
        <CardTitle>Receive goods</CardTitle>
        <CardDescription>Count what actually arrived. It goes into this branch&apos;s stock straight away; the rest stays due.</CardDescription>
      </CardHeader>
      <CardContent>
        <form action={action} className="space-y-3">
          <input type="hidden" name="po_id" value={poId} />
          <ul className="divide-y rounded-lg border text-sm">
            {open.map((l) => {
              const due = l.qty - l.received_qty;
              return (
                <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                  <div className="min-w-0">
                    <div className="font-medium">{l.label}</div>
                    <div className="text-xs text-muted-foreground">
                      {l.received_qty} of {l.qty} received · {due} due
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Input
                      aria-label={`Received now of ${l.label}`}
                      name={`qty_${l.id}`}
                      type="number"
                      min={0}
                      max={due}
                      step={1}
                      className="w-24"
                      value={qty[l.id] ?? ""}
                      placeholder="0"
                      onChange={(e) => setQty((q) => ({ ...q, [l.id]: e.target.value }))}
                    />
                    <Button type="button" variant="outline" size="sm" onClick={() => setQty((q) => ({ ...q, [l.id]: String(due) }))}>
                      All {due}
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="flex flex-wrap items-end gap-2">
            <Field label="GRN / delivery note" htmlFor="po-grn" className="min-w-48 flex-1">
              <Input id="po-grn" name="reference" maxLength={200} placeholder="e.g. GRN-118, container no." />
            </Field>
            <Button type="submit" disabled={saving || total <= 0}>
              <PackageCheck /> Receive {total > 0 ? `${total} unit${total === 1 ? "" : "s"}` : ""}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
