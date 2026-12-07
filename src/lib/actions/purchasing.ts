"use server";

import { revalidatePath } from "next/cache";
import { CAN } from "@/lib/constants";
import type { ActionResult, PoStatus } from "@/lib/types";
import { branchFor, dbError, deny, getActor, isoDate, num, str } from "./_shared";

function revalidate(id?: string) {
  revalidatePath("/dashboard/purchasing");
  if (id) revalidatePath(`/dashboard/purchasing/${id}`);
}

const UUID = /^[0-9a-f-]{36}$/;

/** New supplier, or edit one (id present). Suppliers are shared by every branch. */
export async function saveSupplier(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, CAN.purchasing);
  if (denied) return denied;
  const id = str(formData.get("id"));
  const name = str(formData.get("name"));
  if (!name) return { ok: false, error: "Enter the supplier's name." };
  const email = str(formData.get("email"));
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: "Enter a valid email address." };
  const row = {
    name,
    contact_person: str(formData.get("contact_person")),
    phone: str(formData.get("phone")),
    email,
    ntn: str(formData.get("ntn")),
    address: str(formData.get("address")),
    notes: str(formData.get("notes")),
  };
  const { data, error } = id
    ? await supabase.from("suppliers").update(row).eq("id", id).select("id")
    : await supabase.from("suppliers").insert(row).select("id");
  if (error) {
    if (error.code === "23505") return { ok: false, error: "A supplier with this name already exists." };
    return dbError(error);
  }
  if (!data?.length) return { ok: false, error: "Supplier not found." };
  revalidatePath("/dashboard/purchasing/suppliers");
  revalidate();
  return { ok: true, id: data[0].id, message: id ? "Supplier updated" : "Supplier added" };
}

export async function setSupplierActive(id: string, active: boolean): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, CAN.purchasing);
  if (denied) return denied;
  const { data, error } = await supabase.from("suppliers").update({ is_active: active }).eq("id", id).select("id");
  if (error) return dbError(error);
  if (!data?.length) return { ok: false, error: "Supplier not found." };
  revalidatePath("/dashboard/purchasing/suppliers");
  return { ok: true, message: active ? "Supplier reactivated" : "Supplier deactivated" };
}

/** Opens a draft PO for a supplier, delivering to a branch; lines are added on the PO page. */
export async function createPurchaseOrder(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, CAN.purchasing);
  if (denied) return denied;
  const supplier_id = str(formData.get("supplier_id"));
  const branch_id = branchFor(profile!, formData.get("branch_id"));
  if (!supplier_id) return { ok: false, error: "Select a supplier." };
  if (!branch_id) return { ok: false, error: "Select the receiving branch." };
  const expected = str(formData.get("expected_on"));
  const expected_on = expected ? isoDate(expected) : null;
  if (expected && !expected_on) return { ok: false, error: "Enter a valid expected date." };
  // The PO number and status are set by a database trigger.
  const { data, error } = await supabase
    .from("purchase_orders")
    .insert({ supplier_id, branch_id, expected_on, notes: str(formData.get("notes")), po_no: "" })
    .select("id")
    .single();
  if (error) return dbError(error);
  revalidate();
  return { ok: true, id: data.id, message: "Draft PO started · add items" };
}

const validLine = (qty: number, cost: number): ActionResult | null => {
  if (!Number.isInteger(qty) || qty < 1) return { ok: false, error: "Quantity must be a whole number of at least 1." };
  if (!Number.isFinite(cost) || cost < 0) return { ok: false, error: "Enter a valid unit cost." };
  return null;
};

export async function addPoItem(poId: string, equipmentId: string, qty: number, unitCost: number): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, CAN.purchasing);
  if (denied) return denied;
  const bad = validLine(qty, unitCost);
  if (bad) return bad;
  // Same item again: add to the existing line instead of a duplicate.
  const { data: existing } = await supabase
    .from("purchase_order_items")
    .select("id, qty")
    .eq("po_id", poId)
    .eq("equipment_id", equipmentId)
    .maybeSingle();
  const { error } = existing
    ? await supabase.from("purchase_order_items").update({ qty: existing.qty + qty, unit_cost_pkr: unitCost }).eq("id", existing.id)
    : await supabase.from("purchase_order_items").insert({
        po_id: poId,
        equipment_id: equipmentId,
        qty,
        unit_cost_pkr: unitCost,
        branch_id: 0, // set from the PO by a database trigger
      });
  if (error) return dbError(error);
  revalidate(poId);
  return { ok: true, message: existing ? "Quantity updated" : "Item added" };
}

export async function updatePoItem(poId: string, itemId: string, qty: number, unitCost: number): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, CAN.purchasing);
  if (denied) return denied;
  const bad = validLine(qty, unitCost);
  if (bad) return bad;
  const { data, error } = await supabase
    .from("purchase_order_items")
    .update({ qty, unit_cost_pkr: unitCost })
    .eq("id", itemId)
    .select("id");
  if (error) return dbError(error);
  if (!data?.length) return { ok: false, error: "Line not found or not editable." };
  revalidate(poId);
  return { ok: true };
}

export async function removePoItem(poId: string, itemId: string): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, CAN.purchasing);
  if (denied) return denied;
  const { data, error } = await supabase.from("purchase_order_items").delete().eq("id", itemId).select("id");
  if (error) return dbError(error);
  if (!data?.length) return { ok: false, error: "Line not found or not editable." };
  revalidate(poId);
  return { ok: true, message: "Item removed" };
}

/** Supplier reference, expected date and notes (the supplier itself only while a draft). */
export async function updatePoDetails(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, CAN.purchasing);
  if (denied) return denied;
  const id = str(formData.get("id"));
  if (!id) return { ok: false, error: "Missing PO id" };
  const expected = str(formData.get("expected_on"));
  const expected_on = expected ? isoDate(expected) : null;
  if (expected && !expected_on) return { ok: false, error: "Enter a valid expected date." };
  const patch: Record<string, unknown> = {
    supplier_ref: str(formData.get("supplier_ref")),
    expected_on,
    notes: str(formData.get("notes")),
  };
  const supplier_id = str(formData.get("supplier_id"));
  if (supplier_id) patch.supplier_id = supplier_id;
  const { data, error } = await supabase.from("purchase_orders").update(patch).eq("id", id).select("id");
  if (error) return dbError(error);
  if (!data?.length) return { ok: false, error: "Purchase order not found or not editable." };
  revalidate(id);
  return { ok: true, message: "PO updated" };
}

const NEXT: Record<PoStatus, PoStatus[]> = {
  draft: ["ordered", "cancelled"],
  ordered: ["draft", "cancelled"],
  partially_received: ["received"],
  received: [],
  cancelled: [],
};

/**
 * Places, reopens or cancels a PO, or closes a part-received one short. Receiving goods
 * (which moves it to part received / received) is done by receivePurchaseOrder.
 */
export async function setPoStatus(id: string, status: PoStatus, reason?: string): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, CAN.purchasing);
  if (denied) return denied;
  const { data: po } = await supabase.from("purchase_orders").select("status").eq("id", id).single();
  if (!po) return { ok: false, error: "Purchase order not found." };
  if (!NEXT[po.status as PoStatus].includes(status)) return { ok: false, error: `A PO cannot go from ${po.status} to ${status}.` };
  const close_reason = reason?.trim();
  if ((status === "cancelled" || status === "received") && !close_reason) return { ok: false, error: "Give a reason." };

  const { data, error } = await supabase
    .from("purchase_orders")
    .update({ status, ...(close_reason ? { close_reason } : {}) })
    .eq("id", id)
    .select("id");
  if (error) return dbError(error);
  if (!data?.length) return { ok: false, error: "Purchase order not found or not editable." };
  revalidate(id);
  const msg: Partial<Record<PoStatus, string>> = {
    ordered: "PO placed with the supplier",
    draft: "Back to draft",
    cancelled: "PO cancelled",
    received: "PO closed · the rest will not arrive",
  };
  return { ok: true, message: msg[status] };
}

/** Goods arriving against a PO: fields qty_<itemId>. Stock goes into the PO's branch. */
export async function receivePurchaseOrder(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, CAN.purchasing);
  if (denied) return denied;
  const id = str(formData.get("po_id"));
  if (!id) return { ok: false, error: "Missing PO id" };
  const lines: { item_id: string; qty: number }[] = [];
  for (const [key, value] of formData.entries()) {
    if (!key.startsWith("qty_")) continue;
    const item_id = key.slice(4);
    const qty = num(value);
    if (!UUID.test(item_id) || qty == null || qty === 0) continue;
    if (!Number.isInteger(qty) || qty < 0) return { ok: false, error: "Quantities must be whole, positive numbers." };
    lines.push({ item_id, qty });
  }
  if (!lines.length) return { ok: false, error: "Enter at least one quantity received." };
  const { error } = await supabase.rpc("receive_purchase_order", {
    p_po: id,
    p_lines: lines,
    p_reference: str(formData.get("reference")),
  });
  if (error) return dbError(error);
  revalidate(id);
  revalidatePath("/dashboard/stock");
  revalidatePath("/dashboard");
  const units = lines.reduce((s, l) => s + l.qty, 0);
  return { ok: true, message: `${units} unit${units === 1 ? "" : "s"} received into stock` };
}

/** Drafts and cancelled POs only (managers). */
export async function deletePurchaseOrder(id: string): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, CAN.purchasing);
  if (denied) return denied;
  const { data, error } = await supabase.from("purchase_orders").delete().eq("id", id).select("id");
  if (error) return dbError(error);
  if (!data?.length) return { ok: false, error: "Only draft or cancelled POs can be deleted." };
  revalidate();
  return { ok: true, message: "Purchase order deleted" };
}
