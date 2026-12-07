"use server";

import { revalidatePath } from "next/cache";
import { CAN, EXTENDED_WARRANTY_YEARS, PAYMENT_METHODS } from "@/lib/constants";
import type { ActionResult, OrderStatus, PaymentMethod } from "@/lib/types";
import { dbError, deny, getActor, isoDate, num, str } from "./_shared";

function revalidate(id?: string) {
  revalidatePath("/dashboard/orders");
  if (id) revalidatePath(`/dashboard/orders/${id}`);
  revalidatePath("/dashboard/stock");
  revalidatePath("/dashboard");
}

/** Opens a draft quotation for an account; lines are added on the order page. */
export async function createOrder(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, CAN.trade);
  if (denied) return denied;
  const account_id = str(formData.get("account_id"));
  if (!account_id) return { ok: false, error: "Select an account." };
  // branch_id and brand are taken from the account by a database trigger.
  const { data, error } = await supabase
    .from("sales_orders")
    .insert({ account_id, branch_id: 0, notes: str(formData.get("notes")) })
    .select("id")
    .single();
  if (error) return dbError(error);
  revalidate();
  return { ok: true, id: data.id, message: "Quotation started · add items" };
}

export async function addOrderItem(orderId: string, equipmentId: string, qty: number, unitPrice?: number | null): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, CAN.trade);
  if (denied) return denied;
  if (!Number.isInteger(qty) || qty < 1) return { ok: false, error: "Quantity must be a whole number of at least 1." };
  if (unitPrice != null && (!Number.isFinite(unitPrice) || unitPrice < 0)) return { ok: false, error: "Enter a valid price." };

  // Same item again: add to the existing line instead of a duplicate.
  const { data: existing } = await supabase
    .from("sales_order_items")
    .select("id, qty")
    .eq("order_id", orderId)
    .eq("equipment_id", equipmentId)
    .maybeSingle();
  const { error } = existing
    ? await supabase
        .from("sales_order_items")
        .update({ qty: existing.qty + qty, ...(unitPrice != null ? { unit_price_pkr: unitPrice } : {}) })
        .eq("id", existing.id)
    : await supabase.from("sales_order_items").insert({
        order_id: orderId,
        equipment_id: equipmentId,
        qty,
        // null lets the database fill in the catalog price
        unit_price_pkr: unitPrice ?? null,
        branch_id: 0, // set from the order by a database trigger
      });
  if (error) return dbError(error);
  revalidate(orderId);
  return { ok: true, message: existing ? "Quantity updated" : "Item added" };
}

export async function updateOrderItem(orderId: string, itemId: string, qty: number, unitPrice: number): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, CAN.trade);
  if (denied) return denied;
  if (!Number.isInteger(qty) || qty < 1) return { ok: false, error: "Quantity must be a whole number of at least 1." };
  if (!Number.isFinite(unitPrice) || unitPrice < 0) return { ok: false, error: "Enter a valid price." };
  const { data, error } = await supabase
    .from("sales_order_items")
    .update({ qty, unit_price_pkr: unitPrice })
    .eq("id", itemId)
    .select("id");
  if (error) return dbError(error);
  if (!data?.length) return { ok: false, error: "Line not found or not editable." };
  revalidate(orderId);
  return { ok: true };
}

export async function removeOrderItem(orderId: string, itemId: string): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, CAN.trade);
  if (denied) return denied;
  const { data, error } = await supabase.from("sales_order_items").delete().eq("id", itemId).select("id");
  if (error) return dbError(error);
  if (!data?.length) return { ok: false, error: "Line not found or not editable." };
  revalidate(orderId);
  return { ok: true, message: "Item removed" };
}

/** Discount, validity and notes (discount and validity only while a quotation). */
export async function updateOrderTerms(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, CAN.trade);
  if (denied) return denied;
  const id = str(formData.get("id"));
  if (!id) return { ok: false, error: "Missing order id" };
  const discount_pkr = num(formData.get("discount_pkr")) ?? 0;
  if (discount_pkr < 0) return { ok: false, error: "Discount cannot be negative." };
  const valid_until = isoDate(formData.get("valid_until"));
  if (!valid_until) return { ok: false, error: "Enter a valid date." };
  const { data, error } = await supabase
    .from("sales_orders")
    .update({ discount_pkr, valid_until, notes: str(formData.get("notes")) })
    .eq("id", id)
    .select("id");
  if (error) return dbError(error);
  if (!data?.length) return { ok: false, error: "Order not found or not editable." };
  revalidate(id);
  return { ok: true, message: "Order updated" };
}

const NEXT: Record<OrderStatus, OrderStatus[]> = {
  quotation: ["confirmed", "cancelled"],
  confirmed: ["quotation", "dispatched", "cancelled"],
  dispatched: ["delivered"],
  delivered: [],
  cancelled: [],
};

/** Moves an order along quotation -> confirmed -> dispatched -> delivered. Dispatch takes stock. */
export async function setOrderStatus(id: string, status: OrderStatus, reason?: string): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, CAN.trade);
  if (denied) return denied;
  const { data: order } = await supabase.from("sales_orders").select("status").eq("id", id).single();
  if (!order) return { ok: false, error: "Order not found." };
  if (!NEXT[order.status as OrderStatus].includes(status))
    return { ok: false, error: `An order cannot go from ${order.status} to ${status}.` };
  const cancel_reason = reason?.trim();
  if (status === "cancelled" && !cancel_reason) return { ok: false, error: "Give a reason for cancelling." };

  const { data, error } = await supabase
    .from("sales_orders")
    .update({ status, ...(status === "cancelled" ? { cancel_reason } : {}) })
    .eq("id", id)
    .select("id");
  if (error) return dbError(error);
  if (!data?.length) return { ok: false, error: "Order not found or not editable." };
  revalidate(id);
  const msg: Record<OrderStatus, string> = {
    quotation: "Back to quotation",
    confirmed: "Order confirmed",
    dispatched: "Dispatched · stock updated",
    delivered: "Marked delivered",
    cancelled: "Order cancelled",
  };
  return { ok: true, message: msg[status] };
}

/** One receipt against a confirmed or later order; the order's received total is their sum. */
export async function addPayment(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, CAN.trade);
  if (denied) return denied;
  const order_id = str(formData.get("order_id"));
  const amount_pkr = num(formData.get("amount_pkr"));
  const paid_on = isoDate(formData.get("paid_on"));
  const method = str(formData.get("method")) as PaymentMethod | null;
  if (!order_id) return { ok: false, error: "Missing order id" };
  if (amount_pkr == null || amount_pkr <= 0) return { ok: false, error: "Enter an amount above zero." };
  if (!paid_on) return { ok: false, error: "Enter the date received." };
  if (!method || !PAYMENT_METHODS.some((m) => m.value === method)) return { ok: false, error: "Select how it was paid." };
  const { error } = await supabase.from("order_payments").insert({
    order_id,
    branch_id: 0, // set from the order by a database trigger
    amount_pkr,
    paid_on,
    method,
    reference: str(formData.get("reference")),
  });
  if (error) return dbError(error);
  revalidate(order_id);
  revalidatePath("/dashboard/accounts");
  return { ok: true, message: "Payment recorded" };
}

/** Removes a mistaken payment entry (branch managers). Entries are never edited. */
export async function deletePayment(orderId: string, paymentId: string): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, ["super_admin", "branch_manager"]);
  if (denied) return denied;
  const { data, error } = await supabase.from("order_payments").delete().eq("id", paymentId).select("id");
  if (error) return dbError(error);
  if (!data?.length) return { ok: false, error: "Payment not found or not permitted." };
  revalidate(orderId);
  revalidatePath("/dashboard/accounts");
  return { ok: true, message: "Payment removed" };
}

/** Goods coming back from a dispatched order: stock goes back in and the order is credited. */
export async function recordReturn(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, CAN.trade);
  if (denied) return denied;
  const order_id = str(formData.get("order_id"));
  const equipment_id = str(formData.get("equipment_id"));
  const qty = num(formData.get("qty"));
  const reason = str(formData.get("reason"));
  if (!order_id || !equipment_id) return { ok: false, error: "Select the item coming back." };
  if (qty == null || !Number.isInteger(qty) || qty < 1) return { ok: false, error: "Quantity must be a whole number of at least 1." };
  if (!reason) return { ok: false, error: "Give a reason for the return." };
  const { error } = await supabase.from("order_returns").insert({
    order_id,
    equipment_id,
    qty,
    reason,
    branch_id: 0, // set from the order by a database trigger
    unit_price_pkr: 0, // set from the order line by a database trigger
  });
  if (error) return dbError(error);
  revalidate(order_id);
  revalidatePath("/dashboard/accounts");
  return { ok: true, message: `${qty} returned to stock · order credited` };
}

export async function deleteOrder(id: string): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, ["super_admin", "branch_manager"]);
  if (denied) return denied;
  const { data, error } = await supabase.from("sales_orders").delete().eq("id", id).select("id");
  if (error) return dbError(error);
  if (!data?.length) return { ok: false, error: "Only quotations and cancelled orders can be deleted." };
  revalidate();
  return { ok: true, message: "Order deleted" };
}

/** Serials for one line of a dispatched order go into the Warranty Vault. */
export async function recordOrderSerials(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, CAN.trade);
  if (denied) return denied;
  const order_id = str(formData.get("order_id"));
  const equipment_id = str(formData.get("equipment_id"));
  const serials = (str(formData.get("serials")) ?? "")
    .split(/[\s,;]+/)
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
  if (!order_id || !equipment_id || !serials.length) return { ok: false, error: "Enter at least one serial number." };
  if (new Set(serials).size !== serials.length) return { ok: false, error: "Duplicate serials in the list." };

  const [{ data: order }, { data: item }] = await Promise.all([
    supabase.from("sales_orders").select("id, branch_id, status, dispatched_at").eq("id", order_id).single(),
    supabase.from("equipment_catalog").select("warranty_years").eq("id", equipment_id).single(),
  ]);
  if (!order || !item) return { ok: false, error: "Order or item not found." };
  if (!["dispatched", "delivered"].includes(order.status)) return { ok: false, error: "Record serials once the order is dispatched." };

  // The warranty runs from the dispatch date for the catalog's basic term.
  const sold = (order.dispatched_at ?? new Date().toISOString()).slice(0, 10);
  const expires = new Date(`${sold}T00:00:00Z`);
  expires.setUTCFullYear(expires.getUTCFullYear() + item.warranty_years);

  const { error } = await supabase.from("equipment_units").insert(
    serials.map((serial_no) => ({
      sales_order_id: order_id,
      branch_id: order.branch_id,
      equipment_id,
      serial_no,
      installed_on: sold,
      warranty_expires_on: expires.toISOString().slice(0, 10),
    }))
  );
  if (error) return dbError(error);
  revalidate(order_id);
  revalidatePath("/dashboard/warranty");
  return { ok: true, message: `${serials.length} serial(s) recorded · warranty starts ${sold}` };
}

/** Extends a sold unit's warranty to the full extended term (e.g. Huawei 5 -> 10 years). */
export async function extendWarranty(unitId: string): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, [...new Set([...CAN.trade, ...CAN.editWarranty])]);
  if (denied) return denied;
  const { data: unit } = await supabase
    .from("equipment_units")
    .select("id, installed_on, warranty_expires_on, warranty_extended")
    .eq("id", unitId)
    .single();
  if (!unit) return { ok: false, error: "Serial not found." };
  if (unit.warranty_extended) return { ok: false, error: "This warranty is already extended." };
  const until = new Date(`${unit.installed_on}T00:00:00Z`);
  until.setUTCFullYear(until.getUTCFullYear() + EXTENDED_WARRANTY_YEARS);
  const iso = until.toISOString().slice(0, 10);
  if (iso <= unit.warranty_expires_on) return { ok: false, error: `The warranty already runs ${EXTENDED_WARRANTY_YEARS} years or more.` };
  const { data, error } = await supabase
    .from("equipment_units")
    .update({ warranty_extended: true, warranty_expires_on: iso })
    .eq("id", unitId)
    .select("id");
  if (error) return dbError(error);
  if (!data?.length) return { ok: false, error: "Not permitted for this serial." };
  revalidatePath("/dashboard/warranty");
  revalidatePath("/dashboard/orders", "layout");
  return { ok: true, message: `Warranty extended to ${EXTENDED_WARRANTY_YEARS} years (until ${iso})` };
}
