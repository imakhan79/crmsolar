"use client";

import { useActionState, useState } from "react";
import { Plus } from "lucide-react";
import { createTicket } from "@/lib/actions/tickets";
import { BRANCHES, TICKET_CATEGORIES, TICKET_PRIORITIES } from "@/lib/constants";
import type { ActionResult } from "@/lib/types";
import { toastResult } from "@/components/app/toast-result";
import { NativeSelect } from "@/components/app/native-select";
import { Field } from "@/components/app/field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

export function NewTicketDialog({
  projects,
  technicians,
  isSuperAdmin,
  defaultBranchId,
}: {
  projects: { id: string; label: string; branch_id: number }[];
  technicians: { id: string; name: string; branch_id: number | null }[];
  isSuperAdmin: boolean;
  defaultBranchId: number | null;
}) {
  const [open, setOpen] = useState(false);
  const [projectId, setProjectId] = useState("");
  const [branchId, setBranchId] = useState(defaultBranchId ?? 1);
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(async (prev, fd) => {
    const res = await createTicket(prev, fd);
    toastResult(res);
    if (res.ok) setOpen(false);
    return res;
  }, null);
  const effectiveBranch = projects.find((p) => p.id === projectId)?.branch_id ?? branchId;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button />}>
        <Plus /> New ticket
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Log support ticket</DialogTitle>
          <DialogDescription>SLA deadline is set automatically from priority.</DialogDescription>
        </DialogHeader>
        <form action={action} className="grid gap-3">
          <Field label="Customer project" htmlFor="project_id">
            <NativeSelect id="project_id" name="project_id" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
              <option value="">Not an AE Power project / walk-in</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>{p.label}</option>
              ))}
            </NativeSelect>
          </Field>
          {!projectId && (
            <div className="grid gap-3 sm:grid-cols-2">
              {isSuperAdmin && (
                <Field label="Branch" htmlFor="branch_id" className="sm:col-span-2">
                  <NativeSelect id="branch_id" name="branch_id" value={branchId} onChange={(e) => setBranchId(Number(e.target.value))}>
                    {BRANCHES.map((b) => (
                      <option key={b.id} value={b.id}>{b.city}</option>
                    ))}
                  </NativeSelect>
                </Field>
              )}
              <Field label="Customer name *" htmlFor="customer_name">
                <Input id="customer_name" name="customer_name" required />
              </Field>
              <Field label="Phone" htmlFor="phone">
                <Input id="phone" name="phone" inputMode="tel" />
              </Field>
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Issue category" htmlFor="category">
              <NativeSelect id="category" name="category" required defaultValue="inverter_error">
                {TICKET_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>{c.label}</option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Priority" htmlFor="priority">
              <NativeSelect id="priority" name="priority" defaultValue="medium">
                {TICKET_PRIORITIES.map((p) => (
                  <option key={p.value} value={p.value}>{p.label} ({p.slaHours}h SLA)</option>
                ))}
              </NativeSelect>
            </Field>
          </div>
          <Field label="Assign technician" htmlFor="assigned_to">
            <NativeSelect id="assigned_to" name="assigned_to" defaultValue="">
              <option value="">Unassigned</option>
              {technicians.filter((t) => t.branch_id === effectiveBranch).map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Description" htmlFor="description">
            <Textarea id="description" name="description" rows={3} placeholder="Error code, inverter display, customer observation…" />
          </Field>
          {state && !state.ok && <p className="text-sm text-destructive">{state.error}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={pending}>{pending ? "Creating…" : "Create ticket"}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
