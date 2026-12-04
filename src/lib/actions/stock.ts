"use server";

import { revalidatePath } from "next/cache";
import { CAN } from "@/lib/constants";
import type { ActionResult } from "@/lib/types";
import { branchFor, dbError, deny, getActor, num, str } from "./_shared";

function revalidate() {
  revalidatePath("/dashboard/stock");
  revalidatePath("/dashboard");
}

/** Goods received (positive) or a stock-count correction (either sign). */
export async function recordStock(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, CAN.stock);
  if (denied) return denied;
  const kind = str(formData.get("kind"));
  const equipment_id = str(formData.get("equipment_id"));
  const qty = num(formData.get("qty"));
  const branch_id = branchFor(profile!, formData.get("branch_id"));
  if (kind !== "receipt" && kind !== "adjustment") return { ok: false, error: "Unknown movement type." };
  if (!equipment_id) return { ok: false, error: "Select an item." };
  if (!branch_id) return { ok: false, error: "Select a branch." };
  if (qty == null || !Number.isInteger(qty) || qty === 0) return { ok: false, error: "Enter a whole, non-zero quantity." };
  if (kind === "receipt" && qty < 0) return { ok: false, error: "A receipt must add stock." };
  const note = str(formData.get("note"));
  if (kind === "adjustment" && !note) return { ok: false, error: "Say why the count changed (e.g. damaged, stock count)." };

  const { error } = await supabase.from("stock_movements").insert({ branch_id, equipment_id, qty_change: qty, kind, note });
  if (error) return dbError(error);
  revalidate();
  return { ok: true, message: kind === "receipt" ? `${qty} received` : "Stock adjusted" };
}

export async function transferStock(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, CAN.stock);
  if (denied) return denied;
  const equipment_id = str(formData.get("equipment_id"));
  const from = branchFor(profile!, formData.get("from_branch"));
  const to = num(formData.get("to_branch"));
  const qty = num(formData.get("qty"));
  if (!equipment_id || !from || !to) return { ok: false, error: "Choose the item and both branches." };
  if (qty == null || !Number.isInteger(qty) || qty <= 0) return { ok: false, error: "Enter a whole, positive quantity." };

  const { error } = await supabase.rpc("transfer_stock", {
    p_equipment_id: equipment_id,
    p_from: from,
    p_to: to,
    p_qty: qty,
    p_note: str(formData.get("note")),
  });
  if (error) return dbError(error);
  revalidate();
  return { ok: true, message: `${qty} transferred` };
}
