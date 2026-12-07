"use client";

import { useActionState, useState, useTransition } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { addProjectPayment, deleteProjectPayment, setContractValue } from "@/lib/actions/projects";
import { PAYMENT_METHODS, PROJECT_PAYMENT_STAGES, labelOf } from "@/lib/constants";
import { formatDate, formatPKR } from "@/lib/format";
import type { ActionResult, PaymentMethod, ProjectPaymentStage } from "@/lib/types";
import { toastResult } from "@/components/app/toast-result";
import { Field } from "@/components/app/field";
import { NativeSelect } from "@/components/app/native-select";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

export type ProjectPaymentRow = {
  id: string;
  amount_pkr: number;
  paid_on: string;
  method: PaymentMethod;
  stage: ProjectPaymentStage;
  reference: string | null;
  by: string | null;
};

function useToastAction(fn: (prev: ActionResult | null, fd: FormData) => Promise<ActionResult>, onOk?: () => void) {
  return useActionState<ActionResult | null, FormData>(async (prev, fd) => {
    const res = await fn(prev, fd);
    toastResult(res);
    if (res.ok) onOk?.();
    return res;
  }, null);
}

/** Contract value, what the customer has paid, and each receipt. */
export function ProjectPaymentsPanel({
  projectId,
  contractValue,
  payments,
  canEdit,
  canManage,
  today,
}: {
  projectId: string;
  contractValue: number;
  payments: ProjectPaymentRow[];
  /** Record receipts (managers and sales). */
  canEdit: boolean;
  /** Change the contract value and remove mistaken entries (managers). */
  canManage: boolean;
  /** YYYY-MM-DD in Pakistan time, from the server (avoids a hydration mismatch). */
  today: string;
}) {
  const paid = payments.reduce((s, p) => s + Number(p.amount_pkr), 0);
  const balance = contractValue - paid;
  const pct = contractValue > 0 ? Math.min(100, Math.round((paid / contractValue) * 100)) : 0;
  const [pending, startTransition] = useTransition();
  const [editing, setEditing] = useState(false);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Customer payments</CardTitle>
        <CardDescription>Receipts against the agreed price. Mistaken entries are removed by a branch manager, never edited.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-3 gap-2 text-sm">
          <div>
            <div className="flex items-center gap-1 text-xs text-muted-foreground">
              Contract value
              {canManage && !editing && (
                <Button variant="ghost" size="icon-xs" aria-label="Change contract value" title="Variations and extra work" onClick={() => setEditing(true)}>
                  <Pencil />
                </Button>
              )}
            </div>
            <div className="font-semibold tabular-nums">{formatPKR(contractValue)}</div>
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
        {contractValue > 0 && (
          <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Share of contract received">
            <div className="h-full bg-primary" style={{ width: `${pct}%` }} />
          </div>
        )}

        {editing && <ContractForm projectId={projectId} value={contractValue} min={paid} onDone={() => setEditing(false)} />}

        {payments.length > 0 && (
          <ul className="divide-y rounded-lg border text-sm">
            {payments.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-2 px-3 py-1.5">
                <div className="min-w-0">
                  <div className="font-medium tabular-nums">
                    {formatPKR(p.amount_pkr)} <span className="font-normal text-muted-foreground">· {labelOf(PROJECT_PAYMENT_STAGES, p.stage)}</span>
                  </div>
                  <div className="truncate text-xs text-muted-foreground">
                    {formatDate(p.paid_on)} · {labelOf(PAYMENT_METHODS, p.method)}
                    {p.reference ? ` · ${p.reference}` : ""}
                    {p.by ? ` · ${p.by}` : ""}
                  </div>
                </div>
                {canManage && (
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Remove payment"
                    title="Remove a mistaken entry"
                    disabled={pending}
                    onClick={() => startTransition(async () => toastResult(await deleteProjectPayment(projectId, p.id)))}
                  >
                    <Trash2 />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}

        {contractValue <= 0 && (
          <p className="text-sm text-muted-foreground">
            No contract value is set{canManage ? "; set it above before recording payments." : ". Ask a branch manager to set it."}
          </p>
        )}
        {canEdit && balance > 0 && (
          <PaymentForm key={payments.length} projectId={projectId} balance={balance} firstPayment={payments.length === 0} today={today} />
        )}
      </CardContent>
    </Card>
  );
}

function ContractForm({ projectId, value, min, onDone }: { projectId: string; value: number; min: number; onDone: () => void }) {
  const [state, action, saving] = useToastAction(setContractValue, onDone);
  return (
    <form action={action} className="flex flex-wrap items-end gap-2 rounded-lg border border-dashed p-3">
      <input type="hidden" name="project_id" value={projectId} />
      <Field label="New contract value (PKR)" htmlFor="contract-value" className="min-w-48 flex-1">
        <Input id="contract-value" name="contract_value_pkr" type="number" min={min} step="any" required defaultValue={value} />
      </Field>
      <Button type="button" variant="outline" onClick={onDone}>Cancel</Button>
      <Button type="submit" disabled={saving}>Save</Button>
      {state && !state.ok && <p className="w-full text-sm text-destructive">{state.error}</p>}
    </form>
  );
}

/** Remounted (and so cleared) after each saved payment, via its key. */
function PaymentForm({ projectId, balance, firstPayment, today }: { projectId: string; balance: number; firstPayment: boolean; today: string }) {
  const [, action, saving] = useToastAction(addProjectPayment);
  const [amount, setAmount] = useState("");
  return (
    <form action={action} className="grid gap-2 sm:grid-cols-2">
      <input type="hidden" name="project_id" value={projectId} />
      <Field label="Amount (PKR) *" htmlFor="pp-amount">
        <div className="flex gap-2">
          <Input
            id="pp-amount"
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
      <Field label="For *" htmlFor="pp-stage">
        <NativeSelect id="pp-stage" name="stage" defaultValue={firstPayment ? "advance" : "installation"}>
          {PROJECT_PAYMENT_STAGES.map((s) => (
            <option key={s.value} value={s.value}>{s.label}</option>
          ))}
        </NativeSelect>
      </Field>
      <Field label="Received on *" htmlFor="pp-date">
        <Input id="pp-date" name="paid_on" type="date" required defaultValue={today} max={today} />
      </Field>
      <Field label="Method *" htmlFor="pp-method">
        <NativeSelect id="pp-method" name="method" defaultValue="bank_transfer">
          {PAYMENT_METHODS.map((m) => (
            <option key={m.value} value={m.value}>{m.label}</option>
          ))}
        </NativeSelect>
      </Field>
      <Field label="Reference" htmlFor="pp-ref" className="sm:col-span-2">
        <Input id="pp-ref" name="reference" maxLength={200} placeholder="Cheque no., transaction ID" />
      </Field>
      <div className="flex justify-end sm:col-span-2">
        <Button type="submit" disabled={saving || !amount}>
          Record payment
        </Button>
      </div>
    </form>
  );
}
