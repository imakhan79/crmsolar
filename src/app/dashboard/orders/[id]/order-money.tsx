"use client";

import { useActionState, useState, useTransition } from "react";
import Link from "next/link";
import { Trash2, Undo2 } from "lucide-react";
import { addPayment, deletePayment, recordReturn } from "@/lib/actions/orders";
import { PAYMENT_METHODS, labelOf } from "@/lib/constants";
import { formatDate, formatPKR } from "@/lib/format";
import type { ActionResult, PaymentMethod } from "@/lib/types";
import { toastResult } from "@/components/app/toast-result";
import { Field } from "@/components/app/field";
import { NativeSelect } from "@/components/app/native-select";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

export type PaymentRow = {
  id: string;
  receipt_no: string;
  amount_pkr: number;
  paid_on: string;
  method: PaymentMethod;
  reference: string | null;
  by: string | null;
};

export type ReturnRow = {
  id: string;
  label: string;
  qty: number;
  credit_pkr: number;
  reason: string;
  created_at: string;
};

/** Returnable lines: what was sold and how much of it has already come back. */
export type ReturnableLine = { equipment_id: string; label: string; sold: number; returned: number };

function useToastAction(fn: (prev: ActionResult | null, fd: FormData) => Promise<ActionResult>) {
  return useActionState<ActionResult | null, FormData>(async (prev, fd) => {
    const res = await fn(prev, fd);
    toastResult(res);
    return res;
  }, null);
}

/** Running figures plus each receipt; new receipts are added, mistakes removed by a manager. */
export function PaymentPanel({
  orderId,
  total,
  returned,
  payments,
  canEdit,
  canDelete,
  today,
}: {
  orderId: string;
  total: number;
  returned: number;
  payments: PaymentRow[];
  canEdit: boolean;
  canDelete: boolean;
  /** YYYY-MM-DD in Pakistan time, from the server (avoids a hydration mismatch). */
  today: string;
}) {
  const paid = payments.reduce((s, p) => s + Number(p.amount_pkr), 0);
  const owed = total - returned;
  const balance = owed - paid;
  const [pending, startTransition] = useTransition();

  return (
    <Card>
      <CardHeader>
        <CardTitle>Payments</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-3 gap-2 text-sm">
          <div>
            <div className="text-xs text-muted-foreground">{returned > 0 ? "Total after returns" : "Total"}</div>
            <div className="font-semibold tabular-nums">{formatPKR(owed)}</div>
          </div>
          <div>
            <div className="text-xs text-muted-foreground">Received</div>
            <div className="font-semibold tabular-nums">{formatPKR(paid)}</div>
          </div>
          <div>
            <div className="text-xs text-muted-foreground">{balance < 0 ? "Refund due" : "Balance"}</div>
            <div className={balance !== 0 ? "font-semibold tabular-nums text-primary" : "font-semibold tabular-nums"}>
              {formatPKR(Math.abs(balance))}
            </div>
          </div>
        </div>

        {payments.length > 0 && (
          <ul className="divide-y rounded-lg border text-sm">
            {payments.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-2 px-3 py-1.5">
                <div className="min-w-0">
                  <div className="font-medium tabular-nums">
                    {formatPKR(p.amount_pkr)}{" "}
                    <Link href={`/dashboard/orders/${orderId}?doc=receipt&payment=${p.id}`} scroll={false} className="font-mono text-xs font-normal text-primary hover:underline">
                      {p.receipt_no}
                    </Link>
                  </div>
                  <div className="truncate text-xs text-muted-foreground">
                    {formatDate(p.paid_on)} · {labelOf(PAYMENT_METHODS, p.method)}
                    {p.reference ? ` · ${p.reference}` : ""}
                    {p.by ? ` · ${p.by}` : ""}
                  </div>
                </div>
                {canDelete && (
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Remove payment"
                    title="Remove a mistaken entry"
                    disabled={pending}
                    onClick={() => startTransition(async () => toastResult(await deletePayment(orderId, p.id)))}
                  >
                    <Trash2 />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}

        {canEdit && balance > 0 && <PaymentForm key={payments.length} orderId={orderId} balance={balance} today={today} />}
      </CardContent>
    </Card>
  );
}

/** Remounted (and so cleared) after each saved payment, via its key. */
function PaymentForm({ orderId, balance, today }: { orderId: string; balance: number; today: string }) {
  const [, action, saving] = useToastAction(addPayment);
  const [amount, setAmount] = useState("");
  return (
    <form action={action} className="grid gap-2 sm:grid-cols-2">
      <input type="hidden" name="order_id" value={orderId} />
      <Field label="Amount (PKR) *" htmlFor="pay-amount">
        <div className="flex gap-2">
          <Input
            id="pay-amount"
            name="amount_pkr"
            type="number"
            min={1}
            max={balance}
            step="any"
            required
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
          <Button type="button" variant="outline" onClick={() => setAmount(String(balance))}>
            Balance
          </Button>
        </div>
      </Field>
      <Field label="Received on *" htmlFor="pay-date">
        <Input id="pay-date" name="paid_on" type="date" required defaultValue={today} max={today} />
      </Field>
      <Field label="Method *" htmlFor="pay-method">
        <NativeSelect id="pay-method" name="method" defaultValue="bank_transfer">
          {PAYMENT_METHODS.map((m) => (
            <option key={m.value} value={m.value}>{m.label}</option>
          ))}
        </NativeSelect>
      </Field>
      <Field label="Reference" htmlFor="pay-ref">
        <Input id="pay-ref" name="reference" maxLength={200} placeholder="Cheque no., transaction ID" />
      </Field>
      <div className="flex justify-end sm:col-span-2">
        <Button type="submit" disabled={saving || !amount}>
          Record payment
        </Button>
      </div>
    </form>
  );
}

/** Goods coming back after dispatch: back into this branch's stock, and the order is credited. */
export function ReturnsPanel({
  orderId,
  lines,
  returns,
  canEdit,
}: {
  orderId: string;
  lines: ReturnableLine[];
  returns: ReturnRow[];
  canEdit: boolean;
}) {
  const open = lines.filter((l) => l.sold > l.returned);
  const [equipmentId, setEquipmentId] = useState(open[0]?.equipment_id ?? "");
  const [, action, saving] = useToastAction(recordReturn);
  const line = open.find((l) => l.equipment_id === equipmentId) ?? open[0];
  const left = line ? line.sold - line.returned : 0;

  if (!returns.length && !(canEdit && open.length)) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Returns</CardTitle>
        <CardDescription>Returned goods go back into this branch&apos;s stock and are credited at the price charged.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {returns.length > 0 && (
          <ul className="divide-y rounded-lg border text-sm">
            {returns.map((r) => (
              <li key={r.id} className="px-3 py-1.5">
                <div className="flex justify-between gap-2">
                  <span className="font-medium">{r.qty} × {r.label}</span>
                  <span className="tabular-nums">− {formatPKR(r.credit_pkr)}</span>
                </div>
                <div className="text-xs text-muted-foreground">{formatDate(r.created_at)} · {r.reason}</div>
              </li>
            ))}
          </ul>
        )}
        {canEdit && open.length > 0 && (
          <form key={returns.length} action={action} className="grid gap-2 sm:grid-cols-[1fr_6rem]">
            <input type="hidden" name="order_id" value={orderId} />
            <Field label="Item" htmlFor="ret-item">
              <NativeSelect id="ret-item" name="equipment_id" value={line?.equipment_id} onChange={(e) => setEquipmentId(e.target.value)}>
                {open.map((l) => (
                  <option key={l.equipment_id} value={l.equipment_id}>
                    {l.label} ({l.sold - l.returned} returnable)
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Qty" htmlFor="ret-qty">
              <Input id="ret-qty" name="qty" type="number" min={1} max={left} step={1} required defaultValue={1} key={line?.equipment_id} />
            </Field>
            <Field label="Reason *" htmlFor="ret-reason" className="sm:col-span-2">
              <Textarea id="ret-reason" name="reason" rows={2} required maxLength={500} placeholder="e.g. Faulty on arrival, wrong model sent, over-ordered" />
            </Field>
            <div className="sm:col-span-2 flex justify-end">
              <Button type="submit" variant="outline" disabled={saving}>
                <Undo2 /> Record return
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
