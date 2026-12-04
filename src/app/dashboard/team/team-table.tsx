"use client";

import { useTransition } from "react";
import { updateMember } from "@/lib/actions/team";
import { BRANCHES, ROLE_LABELS } from "@/lib/constants";
import type { AppRole, Profile } from "@/lib/types";
import { toastResult } from "@/components/app/toast-result";
import { NativeSelect } from "@/components/app/native-select";
import { Card } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export function TeamTable({ members, currentUserId }: { members: Profile[]; currentUserId: string }) {
  const [pending, startTransition] = useTransition();
  const run = (id: string, patch: Parameters<typeof updateMember>[1]) =>
    startTransition(async () => toastResult(await updateMember(id, patch)));

  return (
    <Card className="overflow-x-auto p-0">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead>Email</TableHead>
            <TableHead>Role</TableHead>
            <TableHead>Branch</TableHead>
            <TableHead>Active</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {members.map((m) => {
            const self = m.id === currentUserId;
            return (
              <TableRow key={m.id}>
                <TableCell className="font-medium">
                  {m.full_name}
                  {self && <span className="ml-1 text-xs text-muted-foreground">(you)</span>}
                  {!m.is_active && m.branch_id == null && m.role !== "super_admin" && (
                    <span className="ml-2 rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                      Awaiting approval
                    </span>
                  )}
                </TableCell>
                <TableCell className="text-sm">{m.email}</TableCell>
                <TableCell>
                  <NativeSelect
                    aria-label={`Role for ${m.full_name}`}
                    className="h-7 w-52 text-xs"
                    value={m.role}
                    disabled={pending || self}
                    onChange={(e) => run(m.id, { role: e.target.value as AppRole })}
                  >
                    {Object.entries(ROLE_LABELS).map(([v, l]) => (
                      <option key={v} value={v}>{l}</option>
                    ))}
                  </NativeSelect>
                </TableCell>
                <TableCell>
                  <NativeSelect
                    aria-label={`Branch for ${m.full_name}`}
                    className="h-7 w-36 text-xs"
                    value={m.branch_id ?? ""}
                    disabled={pending}
                    onChange={(e) => run(m.id, { branch_id: e.target.value ? Number(e.target.value) : null })}
                  >
                    <option value="">HQ / none</option>
                    {BRANCHES.map((b) => (
                      <option key={b.id} value={b.id}>{b.city}</option>
                    ))}
                  </NativeSelect>
                </TableCell>
                <TableCell>
                  <Switch
                    checked={m.is_active}
                    disabled={pending || self}
                    onCheckedChange={(v) => run(m.id, { is_active: v })}
                    aria-label={`Active status for ${m.full_name}`}
                  />
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </Card>
  );
}
