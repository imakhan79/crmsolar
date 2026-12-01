"use client";

import { useActionState, useState } from "react";
import { CalendarPlus } from "lucide-react";
import { scheduleSurvey } from "@/lib/actions/surveys";
import type { ActionResult } from "@/lib/types";
import { toastResult } from "@/components/app/toast-result";
import { NativeSelect } from "@/components/app/native-select";
import { Field } from "@/components/app/field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

export function ScheduleSurveyDialog({
  leads,
  engineers,
}: {
  leads: { id: string; label: string; branch_id: number }[];
  engineers: { id: string; name: string; branch_id: number | null }[];
}) {
  const [open, setOpen] = useState(false);
  const [leadId, setLeadId] = useState(leads[0]?.id ?? "");
  const [, action, pending] = useActionState<ActionResult | null, FormData>(async (prev, fd) => {
    const res = await scheduleSurvey(prev, fd);
    toastResult(res);
    if (res.ok) setOpen(false);
    return res;
  }, null);
  const branchId = leads.find((l) => l.id === leadId)?.branch_id;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button />}>
        <CalendarPlus /> Schedule survey
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Schedule site survey</DialogTitle>
          <DialogDescription>The lead moves to “Site Survey Scheduled”.</DialogDescription>
        </DialogHeader>
        <form action={action} className="grid gap-3">
          <Field label="Lead" htmlFor="lead_id">
            <NativeSelect id="lead_id" name="lead_id" value={leadId} onChange={(e) => setLeadId(e.target.value)} required>
              {leads.map((l) => (
                <option key={l.id} value={l.id}>{l.label}</option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Date & time (PKT)" htmlFor="scheduled_at">
            <Input id="scheduled_at" name="scheduled_at" type="datetime-local" required />
          </Field>
          <Field label="Surveyor" htmlFor="surveyor_id">
            <NativeSelect id="surveyor_id" name="surveyor_id" defaultValue="">
              <option value="">Unassigned</option>
              {engineers
                .filter((e) => !branchId || e.branch_id === branchId)
                .map((e) => (
                  <option key={e.id} value={e.id}>{e.name}</option>
                ))}
            </NativeSelect>
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={pending || !leadId}>{pending ? "Scheduling…" : "Schedule"}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
