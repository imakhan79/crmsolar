"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { CheckCircle2, ChevronDown, FileText, ImagePlus, Loader2, ShieldCheck, Upload } from "lucide-react";
import { attachSurveyFiles, saveSurvey, setEngineeringSignoff } from "@/lib/actions/surveys";
import { createClient } from "@/lib/supabase/client";
import { branchName, ROOF_TYPES } from "@/lib/constants";
import { formatDate, formatDateTime, formatNumber, formatPKR } from "@/lib/format";
import type { ActionResult, Disco, SiteSurvey } from "@/lib/types";
import { toastResult } from "@/components/app/toast-result";
import { NativeSelect } from "@/components/app/native-select";
import { Field } from "@/components/app/field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { TONE } from "@/lib/tones";

export type SurveyRow = SiteSurvey & {
  lead: { customer_name: string; phone: string; address: string | null; disco: Disco; utility_ref: string | null; monthly_bill_pkr: number | null } | null;
  surveyorName: string | null;
  signedOffByName: string | null;
  photoUrls: { path: string; url: string | null }[];
  sldUrl: string | null;
};

export function SurveyList({
  rows,
  canEdit,
  canSignOff,
  showBranch,
}: {
  rows: SurveyRow[];
  canEdit: boolean;
  canSignOff: boolean;
  showBranch: boolean;
}) {
  const [filter, setFilter] = useState<"all" | "scheduled" | "completed" | "pending_signoff">("all");
  const filtered = rows.filter((r) =>
    filter === "all"
      ? true
      : filter === "pending_signoff"
        ? r.status === "completed" && !r.engineering_signoff
        : r.status === filter
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5">
        {(
          [
            ["all", "All"],
            ["scheduled", "Scheduled"],
            ["completed", "Completed"],
            ["pending_signoff", "Awaiting sign-off"],
          ] as const
        ).map(([v, l]) => (
          <Button key={v} size="sm" variant={filter === v ? "default" : "outline"} onClick={() => setFilter(v)}>
            {l} ({rows.filter((r) => (v === "all" ? true : v === "pending_signoff" ? r.status === "completed" && !r.engineering_signoff : r.status === v)).length})
          </Button>
        ))}
      </div>
      {filtered.length === 0 && (
        <Card className="p-8 text-center text-sm text-muted-foreground">No surveys in this view.</Card>
      )}
      {filtered.map((r) => (
        <SurveyCard key={r.id} row={r} canEdit={canEdit} canSignOff={canSignOff} showBranch={showBranch} />
      ))}
    </div>
  );
}

function SurveyCard({ row, canEdit, canSignOff, showBranch }: { row: SurveyRow; canEdit: boolean; canSignOff: boolean; showBranch: boolean }) {
  const [open, setOpen] = useState(false);

  return (
    <Card className="gap-0 p-0">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full flex-wrap items-center gap-3 p-4 text-left"
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{row.lead?.customer_name ?? "Unknown lead"}</span>
            <Badge variant="outline">{row.lead?.disco}</Badge>
            {showBranch && <Badge variant="secondary">{branchName(row.branch_id)}</Badge>}
          </div>
          <div className="mt-0.5 text-xs text-muted-foreground">
            {row.lead?.address ?? "—"} · {row.surveyorName ?? "No surveyor"} · {formatDateTime(row.scheduled_at)}
          </div>
        </div>
        <div className="flex items-center gap-2">
          {row.status === "scheduled" && <Badge className={TONE.active}>Scheduled</Badge>}
          {row.status === "completed" && <Badge className={TONE.neutral}>Completed</Badge>}
          {row.engineering_signoff ? (
            <Badge className={TONE.done}><ShieldCheck className="size-3" /> Signed off</Badge>
          ) : (
            row.status === "completed" && <Badge className={TONE.warn}>Awaiting sign-off</Badge>
          )}
          <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} />
        </div>
      </button>

      {open && (
        <div className="border-t p-4">
          <div className="mb-3 flex flex-wrap gap-3 text-sm">
            <Link href={`/dashboard/surveys/${row.id}`} className="font-medium text-primary hover:underline">Open survey page</Link>
            <Link href={`/dashboard/leads/${row.lead_id}`} className="text-muted-foreground hover:text-primary hover:underline">View lead</Link>
          </div>
          <SurveyEditor row={row} canEdit={canEdit} canSignOff={canSignOff} />
        </div>
      )}
    </Card>
  );
}

/** Measurements, engineering sign-off, roof photos and SLD for one survey. */
export function SurveyEditor({ row, canEdit, canSignOff }: { row: SurveyRow; canEdit: boolean; canSignOff: boolean }) {
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(saveSurvey, null);
  const [signing, startSign] = useTransition();

  useEffect(() => toastResult(state), [state]);

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <form action={action} className="grid gap-3 sm:grid-cols-2 lg:col-span-2">
        <input type="hidden" name="id" value={row.id} />
        <Field label="Roof type" htmlFor={`roof-${row.id}`}>
          <NativeSelect id={`roof-${row.id}`} name="roof_type" defaultValue={row.roof_type ?? ""} disabled={!canEdit}>
            <option value="">Select…</option>
            {ROOF_TYPES.map((r) => (
              <option key={r.value} value={r.value}>{r.label}</option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Shadow-free area (sq. ft.)" htmlFor={`sqft-${row.id}`}>
          <Input id={`sqft-${row.id}`} name="shadow_free_sqft" type="number" min={0} step={1} defaultValue={row.shadow_free_sqft ?? ""} disabled={!canEdit} />
        </Field>
        <Field label="Azimuth (° from N, 180 = South)" htmlFor={`az-${row.id}`}>
          <Input id={`az-${row.id}`} name="azimuth_deg" type="number" min={0} max={360} step={0.5} defaultValue={row.azimuth_deg ?? ""} disabled={!canEdit} />
        </Field>
        <Field label="Tilt (°)" htmlFor={`tilt-${row.id}`}>
          <Input id={`tilt-${row.id}`} name="tilt_deg" type="number" min={0} max={90} step={0.5} defaultValue={row.tilt_deg ?? ""} disabled={!canEdit} />
        </Field>
        <Field label="DC cable run (m)" htmlFor={`cable-${row.id}`}>
          <Input id={`cable-${row.id}`} name="dc_cable_run_m" type="number" min={0} step={0.5} defaultValue={row.dc_cable_run_m ?? ""} disabled={!canEdit} />
        </Field>
        <Field label="Earthing feasible?" htmlFor={`earth-${row.id}`}>
          <NativeSelect
            id={`earth-${row.id}`}
            name="earthing_feasible"
            defaultValue={row.earthing_feasible == null ? "" : row.earthing_feasible ? "yes" : "no"}
            disabled={!canEdit}
          >
            <option value="">Not assessed</option>
            <option value="yes">Yes</option>
            <option value="no">No</option>
          </NativeSelect>
        </Field>
        <Field label="Earthing notes" htmlFor={`en-${row.id}`} className="sm:col-span-2">
          <Input id={`en-${row.id}`} name="earthing_notes" defaultValue={row.earthing_notes ?? ""} disabled={!canEdit} />
        </Field>
        <Field label="Structure / civil notes" htmlFor={`sn-${row.id}`} className="sm:col-span-2">
          <Textarea id={`sn-${row.id}`} name="structure_notes" rows={2} defaultValue={row.structure_notes ?? ""} disabled={!canEdit} />
        </Field>
        {canEdit && (
          <div className="flex flex-wrap items-center justify-between gap-3 sm:col-span-2">
            {row.status !== "completed" ? (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="complete" className="size-4 accent-[var(--primary)]" /> Mark survey completed
              </label>
            ) : (
              <span className="flex items-center gap-1 text-sm text-muted-foreground">
                <CheckCircle2 className="size-4 text-emerald-600" /> Survey completed
              </span>
            )}
            <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save survey"}</Button>
          </div>
        )}
        {row.shadow_free_sqft ? (
          <p className="text-xs text-muted-foreground sm:col-span-2">
            Roof capacity estimate: ~{formatNumber(Number(row.shadow_free_sqft) / 75, 1)} kWp at ≈75 sq. ft./kWp
            {row.lead?.monthly_bill_pkr ? ` · monthly bill ${formatPKR(row.lead.monthly_bill_pkr)}` : ""}
          </p>
        ) : null}
      </form>

      <div className="space-y-5">
        <section className="space-y-2">
          <h3 className="text-sm font-medium">Engineering sign-off</h3>
          <div className="flex items-center gap-3 rounded-lg border p-3">
            <Switch
              checked={row.engineering_signoff}
              disabled={!canSignOff || signing}
              onCheckedChange={(v) => startSign(async () => toastResult(await setEngineeringSignoff(row.id, v)))}
              aria-label="Engineering sign-off"
            />
            <div className="text-sm">
              {row.engineering_signoff ? (
                <>
                  Approved by <span className="font-medium">{row.signedOffByName ?? "engineer"}</span>
                  <div className="text-xs text-muted-foreground">{formatDate(row.signed_off_at)}</div>
                </>
              ) : (
                <span className="text-muted-foreground">{canSignOff ? "Toggle to approve design" : "Engineer approval pending"}</span>
              )}
            </div>
          </div>
        </section>
        <FileSection row={row} canEdit={canEdit} />
      </div>
    </div>
  );
}

function FileSection({ row, canEdit }: { row: SurveyRow; canEdit: boolean }) {
  const photoInput = useRef<HTMLInputElement>(null);
  const sldInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"photo" | "sld" | null>(null);

  async function upload(kind: "photo" | "sld", files: FileList | null) {
    if (!files?.length) return;
    setBusy(kind);
    try {
      const supabase = createClient();
      const paths: string[] = [];
      for (const file of Array.from(files)) {
        if (file.size > 10 * 1024 * 1024) {
          toastResult({ ok: false, error: `${file.name} is larger than 10 MB` });
          continue;
        }
        const ext = file.name.split(".").pop()?.toLowerCase() ?? "bin";
        const path = `${row.branch_id}/${row.id}/${kind}-${crypto.randomUUID()}.${ext}`;
        const { error } = await supabase.storage.from("site-surveys").upload(path, file, { contentType: file.type });
        if (error) {
          toastResult({ ok: false, error: `${file.name}: ${error.message}` });
          continue;
        }
        paths.push(path);
      }
      if (paths.length) toastResult(await attachSurveyFiles(row.id, kind, paths));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-medium">Roof photos ({row.photoUrls.length})</h3>
        {canEdit && (
          <>
            <input ref={photoInput} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => upload("photo", e.target.files)} />
            <Button size="sm" variant="outline" disabled={!!busy} onClick={() => photoInput.current?.click()}>
              {busy === "photo" ? <Loader2 className="animate-spin" /> : <ImagePlus />} Add
            </Button>
          </>
        )}
      </div>
      {row.photoUrls.length > 0 ? (
        <div className="grid grid-cols-3 gap-2">
          {row.photoUrls.map((p) =>
            p.url ? (
              <a key={p.path} href={p.url} target="_blank" rel="noreferrer" className="block aspect-square overflow-hidden rounded-md border">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.url} alt="Roof photo" className="size-full object-cover" />
              </a>
            ) : null
          )}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">No photos yet.</p>
      )}

      <div className="flex items-center justify-between pt-2">
        <h3 className="text-sm font-medium">Single-Line Diagram</h3>
        {canEdit && (
          <>
            <input ref={sldInput} type="file" accept="application/pdf,image/png,image/jpeg" hidden onChange={(e) => upload("sld", e.target.files)} />
            <Button size="sm" variant="outline" disabled={!!busy} onClick={() => sldInput.current?.click()}>
              {busy === "sld" ? <Loader2 className="animate-spin" /> : <Upload />} {row.sld_path ? "Replace" : "Upload"}
            </Button>
          </>
        )}
      </div>
      {row.sldUrl ? (
        <a href={row.sldUrl} target="_blank" rel="noreferrer" className="flex items-center gap-2 text-sm text-primary hover:underline">
          <FileText className="size-4" /> View SLD
        </a>
      ) : (
        <p className="text-xs text-muted-foreground">No SLD uploaded.</p>
      )}
    </section>
  );
}
