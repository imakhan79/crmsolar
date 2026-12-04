"use client";

import { useActionState, useTransition } from "react";
import { ShieldPlus } from "lucide-react";
import { extendWarranty, recordOrderSerials } from "@/lib/actions/orders";
import { EXTENDED_WARRANTY_YEARS } from "@/lib/constants";
import { formatDate } from "@/lib/format";
import type { ActionResult } from "@/lib/types";
import { toastResult } from "@/components/app/toast-result";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";

export type SerialLine = {
  equipment_id: string;
  label: string;
  qty: number;
  warrantyYears: number;
  units: { id: string; serial_no: string; warranty_expires_on: string; warranty_extended: boolean }[];
};

/** After dispatch: record each unit's serial so its warranty is tracked in the Warranty Vault. */
export function OrderSerials({ orderId, lines, canEdit }: { orderId: string; lines: SerialLine[]; canEdit: boolean }) {
  const recorded = lines.reduce((s, l) => s + l.units.length, 0);
  const total = lines.reduce((s, l) => s + l.qty, 0);
  return (
    <Card className="print:hidden">
      <CardHeader>
        <CardTitle>Serial numbers &amp; warranty</CardTitle>
        <CardDescription>
          {recorded} of {total} units recorded. Warranty runs from the dispatch date; Huawei units can be extended to{" "}
          {EXTENDED_WARRANTY_YEARS} years.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {lines.map((l) => (
          <SerialLineBlock key={l.equipment_id} orderId={orderId} line={l} canEdit={canEdit} />
        ))}
      </CardContent>
    </Card>
  );
}

function SerialLineBlock({ orderId, line, canEdit }: { orderId: string; line: SerialLine; canEdit: boolean }) {
  const [pending, startTransition] = useTransition();
  const [state, action, saving] = useActionState<ActionResult | null, FormData>(async (prev, fd) => {
    const res = await recordOrderSerials(prev, fd);
    toastResult(res);
    return res;
  }, null);
  const remaining = line.qty - line.units.length;
  const canExtend = line.warrantyYears < EXTENDED_WARRANTY_YEARS;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="font-medium">{line.label}</div>
        <Badge className={remaining === 0 ? "bg-zinc-900 text-white" : "bg-amber-100 text-amber-800"}>
          {line.units.length}/{line.qty} serials
        </Badge>
      </div>
      {line.units.length > 0 && (
        <ul className="divide-y rounded-lg border text-sm">
          {line.units.map((u) => (
            <li key={u.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5">
              <span className="font-mono text-xs">{u.serial_no}</span>
              <span className="flex items-center gap-2 text-xs text-muted-foreground">
                Warranty to {formatDate(u.warranty_expires_on)}
                {u.warranty_extended && <Badge variant="outline">Extended</Badge>}
                {canEdit && canExtend && !u.warranty_extended && (
                  <Button
                    variant="ghost"
                    size="xs"
                    disabled={pending}
                    onClick={() => startTransition(async () => toastResult(await extendWarranty(u.id)))}
                  >
                    <ShieldPlus /> Extend to {EXTENDED_WARRANTY_YEARS} yrs
                  </Button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {canEdit && remaining > 0 && (
        <form action={action} className="flex flex-col gap-2 sm:flex-row sm:items-start">
          <input type="hidden" name="order_id" value={orderId} />
          <input type="hidden" name="equipment_id" value={line.equipment_id} />
          <Textarea
            name="serials"
            rows={2}
            aria-label={`Serials for ${line.label}`}
            placeholder={`Up to ${remaining} serial(s), one per line or separated by commas`}
            className="font-mono text-xs"
          />
          <Button type="submit" variant="outline" disabled={saving}>{saving ? "Saving…" : "Record"}</Button>
        </form>
      )}
      {state && !state.ok && <p className="text-sm text-destructive">{state.error}</p>}
    </div>
  );
}
