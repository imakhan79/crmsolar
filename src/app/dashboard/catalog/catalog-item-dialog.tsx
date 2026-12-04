"use client";

import { useActionState, useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { saveCatalogItem } from "@/lib/actions/catalog";
import { EQUIPMENT_TYPES } from "@/lib/constants";
import type { ActionResult, Equipment, EquipmentType } from "@/lib/types";
import { toastResult } from "@/components/app/toast-result";
import { NativeSelect } from "@/components/app/native-select";
import { Field } from "@/components/app/field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

const RATING: Record<EquipmentType, { label: string; step: number } | null> = {
  panel: { label: "Module power (Wp) *", step: 5 },
  inverter: { label: "AC capacity (kW) *", step: 0.5 },
  battery: { label: "Usable capacity (kWh) *", step: 0.01 },
  ev_charger: { label: "Charging power (kW) *", step: 0.1 },
  accessory: null,
};

export function CatalogItemDialog({ item }: { item?: Equipment }) {
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<EquipmentType>(item?.type ?? "panel");
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(async (prev, fd) => {
    const res = await saveCatalogItem(prev, fd);
    toastResult(res);
    if (res.ok) setOpen(false);
    return res;
  }, null);
  const rating = item ? (item.type === "panel" ? item.rated_w : item.type === "battery" ? item.capacity_kwh : item.capacity_kw) : null;
  const ratingField = RATING[type];
  const p = item ? `cat-${item.id}` : "cat-new";

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {item ? (
        <DialogTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`Edit ${item.brand} ${item.model}`} />}>
          <Pencil />
        </DialogTrigger>
      ) : (
        <DialogTrigger render={<Button />}>
          <Plus /> Add equipment
        </DialogTrigger>
      )}
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{item ? "Edit equipment" : "Add equipment"}</DialogTitle>
          <DialogDescription>New prices apply to proposals and orders created from now on. Items priced 0 stay out of AE Power proposals.</DialogDescription>
        </DialogHeader>
        <form action={action} className="grid gap-3 sm:grid-cols-2">
          {item && <input type="hidden" name="id" value={item.id} />}
          <Field label="Type *" htmlFor={`${p}-type`}>
            {item ? (
              <>
                <input type="hidden" name="type" value={item.type} />
                <Input id={`${p}-type`} value={EQUIPMENT_TYPES.find((t) => t.value === item.type)?.label ?? item.type} disabled />
              </>
            ) : (
              <NativeSelect id={`${p}-type`} name="type" value={type} onChange={(e) => setType(e.target.value as EquipmentType)}>
                {EQUIPMENT_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>{t.label}</option>
                ))}
              </NativeSelect>
            )}
          </Field>
          <Field label="Tier" htmlFor={`${p}-tier`}>
            <Input id={`${p}-tier`} name="tier" defaultValue={item?.tier ?? "Tier-1"} />
          </Field>
          <Field label="Brand *" htmlFor={`${p}-brand`}>
            <Input id={`${p}-brand`} name="brand" required defaultValue={item?.brand} />
          </Field>
          <Field label="Model *" htmlFor={`${p}-model`}>
            <Input id={`${p}-model`} name="model" required defaultValue={item?.model} />
          </Field>
          {ratingField && (
            <Field label={ratingField.label} htmlFor={`${p}-rating`}>
              <Input id={`${p}-rating`} name="rating" type="number" min={0} step={ratingField.step} required defaultValue={rating ?? ""} />
            </Field>
          )}
          <Field label="Warranty (years) *" htmlFor={`${p}-warranty`}>
            <Input id={`${p}-warranty`} name="warranty_years" type="number" min={0} max={40} step={1} required defaultValue={item?.warranty_years ?? 10} />
          </Field>
          <Field label="Unit price (PKR) *" htmlFor={`${p}-price`}>
            <Input id={`${p}-price`} name="unit_price_pkr" type="number" min={0} step={50} required defaultValue={item?.unit_price_pkr ?? ""} />
          </Field>
          <Field label="Low-stock alert at (units)" htmlFor={`${p}-reorder`}>
            <Input id={`${p}-reorder`} name="reorder_level" type="number" min={0} step={1} defaultValue={item?.reorder_level ?? 0} />
          </Field>
          {type === "inverter" && (
            <label className="flex items-center gap-2 self-end pb-2 text-sm">
              <input type="checkbox" name="is_hybrid" defaultChecked={item?.is_hybrid} className="size-4" /> Hybrid (battery-ready)
            </label>
          )}
          {state && !state.ok && <p className="text-sm text-destructive sm:col-span-2">{state.error}</p>}
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save"}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
