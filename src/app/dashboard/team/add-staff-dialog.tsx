"use client";

import { useActionState, useState } from "react";
import { UserPlus } from "lucide-react";
import { createStaff } from "@/lib/actions/team";
import { BRANCHES, ROLE_LABELS } from "@/lib/constants";
import type { ActionResult, AppRole } from "@/lib/types";
import { toastResult } from "@/components/app/toast-result";
import { NativeSelect } from "@/components/app/native-select";
import { Field } from "@/components/app/field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

export function AddStaffDialog() {
  const [open, setOpen] = useState(false);
  const [role, setRole] = useState<AppRole>("sales_exec");
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(async (prev, fd) => {
    const res = await createStaff(prev, fd);
    toastResult(res);
    if (res.ok) setOpen(false);
    return res;
  }, null);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button />}>
        <UserPlus /> Add staff
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add staff member</DialogTitle>
          <DialogDescription>
            Creates a login they can use straight away. Share the temporary password privately and ask them to change it.
          </DialogDescription>
        </DialogHeader>
        <form action={action} className="grid gap-3 sm:grid-cols-2">
          <Field label="Full name *" htmlFor="staff-full_name" className="sm:col-span-2">
            <Input id="staff-full_name" name="full_name" required />
          </Field>
          <Field label="Work email *" htmlFor="staff-email" className="sm:col-span-2">
            <Input id="staff-email" name="email" type="email" required placeholder="name@aepower.pk" autoComplete="off" />
          </Field>
          <Field label="Role *" htmlFor="staff-role">
            <NativeSelect id="staff-role" name="role" value={role} onChange={(e) => setRole(e.target.value as AppRole)}>
              {Object.entries(ROLE_LABELS).map(([v, l]) => (
                <option key={v} value={v}>{l}</option>
              ))}
            </NativeSelect>
          </Field>
          <Field label={role === "super_admin" ? "Branch (HQ)" : "Branch *"} htmlFor="staff-branch">
            <NativeSelect id="staff-branch" name="branch_id" defaultValue="1" disabled={role === "super_admin"}>
              {BRANCHES.map((b) => (
                <option key={b.id} value={b.id}>{b.city}</option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Temporary password * (min 8)" htmlFor="staff-password" className="sm:col-span-2">
            <Input id="staff-password" name="password" type="text" minLength={8} required autoComplete="new-password" />
          </Field>
          {state && !state.ok && <p className="text-sm text-destructive sm:col-span-2">{state.error}</p>}
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={pending}>{pending ? "Creating…" : "Create login"}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
