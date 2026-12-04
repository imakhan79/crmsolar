"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult, EquipmentType } from "@/lib/types";
import { dbError, deny, getActor, num, str } from "./_shared";

const TYPES: EquipmentType[] = ["panel", "inverter", "battery", "ev_charger", "accessory"];

function revalidate() {
  revalidatePath("/dashboard/catalog");
  revalidatePath("/dashboard/proposals/new");
  revalidatePath("/dashboard/stock");
  revalidatePath("/dashboard/orders", "layout");
}

/** Create or update a catalog item. Prices apply to every branch, so super admin only (RLS enforces too). */
export async function saveCatalogItem(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, ["super_admin"]);
  if (denied) return denied;

  const id = str(formData.get("id"));
  const type = str(formData.get("type")) as EquipmentType | null;
  const brand = str(formData.get("brand"));
  const model = str(formData.get("model"));
  const price = num(formData.get("unit_price_pkr"));
  const warranty = num(formData.get("warranty_years"));
  if (!type || !TYPES.includes(type)) return { ok: false, error: "Select an equipment type." };
  if (!brand || !model) return { ok: false, error: "Brand and model are required." };
  if (price == null || price < 0) return { ok: false, error: "Enter a valid unit price." };
  if (warranty == null || warranty < 0 || warranty > 40 || !Number.isInteger(warranty))
    return { ok: false, error: "Warranty must be whole years (0-40)." };

  const rating = num(formData.get("rating"));
  if (type !== "accessory" && (rating == null || rating <= 0)) {
    const what = { panel: "module watts (Wp)", inverter: "AC capacity (kW)", battery: "usable capacity (kWh)", ev_charger: "charging power (kW)" }[type];
    return { ok: false, error: `Enter the ${what}.` };
  }
  const reorder_level = num(formData.get("reorder_level")) ?? 0;
  if (reorder_level < 0 || !Number.isInteger(reorder_level)) return { ok: false, error: "Low-stock alert must be a whole number." };

  const row = {
    type,
    brand,
    model,
    rated_w: type === "panel" ? Math.round(rating!) : null,
    capacity_kw: type === "inverter" || type === "ev_charger" ? rating : null,
    capacity_kwh: type === "battery" ? rating : null,
    reorder_level,
    is_hybrid: type === "inverter" && formData.get("is_hybrid") === "on",
    unit_price_pkr: price,
    warranty_years: warranty,
    tier: str(formData.get("tier")),
  };

  const { data, error } = id
    ? await supabase.from("equipment_catalog").update(row).eq("id", id).select("id")
    : await supabase.from("equipment_catalog").insert(row).select("id");
  if (error) return dbError(error);
  if (!data?.length) return { ok: false, error: "Item not found or not permitted." };
  revalidate();
  return { ok: true, id: data[0].id, message: id ? "Catalog item updated" : "Catalog item added" };
}

export async function setCatalogActive(id: string, active: boolean): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, ["super_admin"]);
  if (denied) return denied;
  const { data, error } = await supabase.from("equipment_catalog").update({ is_active: active }).eq("id", id).select("id");
  if (error) return dbError(error);
  if (!data?.length) return { ok: false, error: "Item not found or not permitted." };
  revalidate();
  return { ok: true, message: active ? "Available in proposals and orders" : "Hidden from new proposals and orders" };
}
