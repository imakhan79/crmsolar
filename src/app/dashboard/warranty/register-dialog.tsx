"use client";

import { useActionState, useState } from "react";
import { Plus } from "lucide-react";
import { registerEquipment } from "@/lib/actions/warranty";
import type { ActionResult } from "@/lib/types";
import { toastResult } from "@/components/app/toast-result";
import { NativeSelect } from "@/components/app/native-select";
import { Field } from "@/components/app/field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

export function RegisterEquipmentDialog({
  projects,
  catalog,
}: {
  projects: { id: string; label: string }[];
  catalog: { id: string; label: string; type: string }[];
}) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(async (prev, fd) => {
    const res = await registerEquipment(prev, fd);
    toastResult(res);
    if (res.ok) setOpen(false);
    return res;
  }, null);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button />}>
        <Plus /> Register serials
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Register equipment serials</DialogTitle>
          <DialogDescription>Warranty expiry is calculated from the install date and the model’s warranty term.</DialogDescription>
        </DialogHeader>
        <form action={action} className="grid gap-3">
          <Field label="Project" htmlFor="project_id">
            <NativeSelect id="project_id" name="project_id" required>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>{p.label}</option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Model" htmlFor="equipment_id">
            <NativeSelect id="equipment_id" name="equipment_id" required>
              {["panel", "inverter", "battery"].map((t) => (
                <optgroup key={t} label={t[0].toUpperCase() + t.slice(1) + "s"}>
                  {catalog.filter((c) => c.type === t).map((c) => (
                    <option key={c.id} value={c.id}>{c.label}</option>
                  ))}
                </optgroup>
              ))}
            </NativeSelect>
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Batch no. (panels)" htmlFor="batch_no">
              <Input id="batch_no" name="batch_no" className="font-mono" placeholder="BATCH-202612-A1" />
            </Field>
            <Field label="Install date" htmlFor="installed_on">
              <Input id="installed_on" name="installed_on" type="date" defaultValue={new Date().toISOString().slice(0, 10)} />
            </Field>
          </div>
          <Field label="Serial numbers (one per line, or comma separated)" htmlFor="serials">
            <Textarea id="serials" name="serials" rows={5} required className="font-mono text-xs" placeholder={"LR5A2612000101\nLR5A2612000102"} />
          </Field>
          <Field label="Notes" htmlFor="notes">
            <Input id="notes" name="notes" />
          </Field>
          {state && !state.ok && <p className="text-sm text-destructive">{state.error}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Register"}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
