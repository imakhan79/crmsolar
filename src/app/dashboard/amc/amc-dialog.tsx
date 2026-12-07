"use client";

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, RefreshCw } from "lucide-react";
import { createAmc } from "@/lib/actions/amc";
import { BRANCHES } from "@/lib/constants";
import type { ActionResult, Brand } from "@/lib/types";
import { toastResult } from "@/components/app/toast-result";
import { NativeSelect } from "@/components/app/native-select";
import { Field } from "@/components/app/field";
import { BrandSelect } from "@/components/app/brand";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

export type AmcProjectOption = { id: string; label: string };

/** Starting values when renewing a contract (same customer, next term). */
export type AmcRenewal = {
  id: string;
  contractNo: string;
  projectId: string | null;
  branchId: number;
  brand: Brand;
  customerName: string;
  phone: string | null;
  siteAddress: string | null;
  systemKw: number | null;
  startDate: string;
  months: number;
  visitsPerYear: number;
  fee: number;
  scope: string | null;
};

const VISIT_CHOICES = [1, 2, 3, 4, 6, 12];
const TERM_CHOICES = [6, 12, 24, 36];
const DEFAULT_SCOPE = "Panel cleaning, visual inspection of modules, structure and cabling, inverter health check and FusionSolar/monitoring review.";

/**
 * New AMC (for a project, or a walk-in customer), or a renewal of an existing one.
 * Opens on the new contract's page once created.
 */
export function AmcDialog({
  projects = [],
  presetProject,
  renewal,
  isSuperAdmin,
  defaultBranchId,
  today,
  trigger = "button",
}: {
  /** Projects the user may pick from (omit when presetProject is given). */
  projects?: AmcProjectOption[];
  /** Fixed project, e.g. from the project page. */
  presetProject?: AmcProjectOption;
  renewal?: AmcRenewal;
  isSuperAdmin: boolean;
  defaultBranchId: number;
  /** YYYY-MM-DD in Pakistan time, from the server. */
  today: string;
  trigger?: "button" | "outline";
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [projectId, setProjectId] = useState(renewal?.projectId ?? presetProject?.id ?? "");
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(async (prev, fd) => {
    const res = await createAmc(prev, fd);
    toastResult(res);
    if (res.ok && res.id) {
      setOpen(false);
      router.push(`/dashboard/amc/${res.id}`);
    }
    return res;
  }, null);
  const walkIn = !projectId;
  const p = renewal ? `amc-renew-${renewal.id}` : `amc-new-${presetProject?.id ?? "x"}`;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button variant={trigger === "outline" ? "outline" : "default"} />}>
        {renewal ? <RefreshCw /> : <Plus />} {renewal ? "Renew" : "New AMC"}
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{renewal ? `Renew ${renewal.contractNo}` : "New maintenance contract"}</DialogTitle>
          <DialogDescription>
            Visits are scheduled evenly across the term, the first on the start date. The term and visit count cannot change afterwards.
          </DialogDescription>
        </DialogHeader>
        <form action={action} className="grid gap-3 sm:grid-cols-2">
          {renewal && <input type="hidden" name="renewed_from" value={renewal.id} />}
          {renewal || presetProject ? (
            <>
              {projectId && <input type="hidden" name="project_id" value={projectId} />}
              {!projectId && renewal && (
                <>
                  <input type="hidden" name="branch_id" value={renewal.branchId} />
                  <input type="hidden" name="brand" value={renewal.brand} />
                </>
              )}
              <div className="rounded-lg bg-muted/60 p-3 text-sm sm:col-span-2">
                {presetProject?.label ?? renewal?.customerName}
              </div>
            </>
          ) : (
            <Field label="Installation" htmlFor={`${p}-project`} className="sm:col-span-2">
              <NativeSelect id={`${p}-project`} name="project_id" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                <option value="">Walk-in customer (system not installed by us)</option>
                {projects.map((pr) => (
                  <option key={pr.id} value={pr.id}>{pr.label}</option>
                ))}
              </NativeSelect>
            </Field>
          )}

          {walkIn && !renewal && (
            <>
              <Field label="Company *" htmlFor={`${p}-brand`}>
                <BrandSelect id={`${p}-brand`} defaultValue="ae_power" />
              </Field>
              {isSuperAdmin ? (
                <Field label="Branch *" htmlFor={`${p}-branch`}>
                  <NativeSelect id={`${p}-branch`} name="branch_id" defaultValue={defaultBranchId}>
                    {BRANCHES.map((b) => (
                      <option key={b.id} value={b.id}>{b.city}</option>
                    ))}
                  </NativeSelect>
                </Field>
              ) : (
                <div className="hidden sm:block" />
              )}
            </>
          )}
          {walkIn && (
            <>
              <Field label="Customer name *" htmlFor={`${p}-name`}>
                <Input id={`${p}-name`} name="customer_name" required maxLength={200} defaultValue={renewal?.customerName} />
              </Field>
              <Field label="Phone" htmlFor={`${p}-phone`}>
                <Input id={`${p}-phone`} name="phone" inputMode="tel" maxLength={50} defaultValue={renewal?.phone ?? ""} />
              </Field>
              <Field label="Site address" htmlFor={`${p}-address`}>
                <Input id={`${p}-address`} name="site_address" maxLength={500} defaultValue={renewal?.siteAddress ?? ""} />
              </Field>
              <Field label="System size (kWp)" htmlFor={`${p}-kw`}>
                <Input id={`${p}-kw`} name="system_kw" type="number" min={0.1} step="any" defaultValue={renewal?.systemKw ?? ""} />
              </Field>
            </>
          )}

          <Field label="Start date *" htmlFor={`${p}-start`}>
            <Input id={`${p}-start`} name="start_date" type="date" required defaultValue={renewal?.startDate ?? today} />
          </Field>
          <Field label="Term *" htmlFor={`${p}-term`}>
            <NativeSelect id={`${p}-term`} name="term_months" defaultValue={renewal?.months ?? 12}>
              {[...new Set([...TERM_CHOICES, renewal?.months ?? 12])].sort((a, b) => a - b).map((m) => (
                <option key={m} value={m}>{m} months</option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Visits per year *" htmlFor={`${p}-visits`}>
            <NativeSelect id={`${p}-visits`} name="visits_per_year" defaultValue={renewal?.visitsPerYear ?? 4}>
              {[...new Set([...VISIT_CHOICES, renewal?.visitsPerYear ?? 4])].sort((a, b) => a - b).map((v) => (
                <option key={v} value={v}>
                  {v === 12 ? "12 · monthly" : v === 4 ? "4 · quarterly" : v === 2 ? "2 · twice a year" : v === 6 ? "6 · every 2 months" : v}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Fee for the term (PKR)" htmlFor={`${p}-fee`}>
            <Input id={`${p}-fee`} name="fee_pkr" type="number" min={0} step={500} defaultValue={renewal?.fee ?? 0} />
          </Field>
          <Field label="What is covered" htmlFor={`${p}-scope`} className="sm:col-span-2">
            <Textarea id={`${p}-scope`} name="scope" rows={3} maxLength={2000} defaultValue={renewal?.scope ?? DEFAULT_SCOPE} />
          </Field>
          {state && !state.ok && <p className="text-sm text-destructive sm:col-span-2">{state.error}</p>}
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={pending}>{pending ? "Creating…" : renewal ? "Create renewal" : "Create contract"}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
