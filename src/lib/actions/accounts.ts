"use server";

import { revalidatePath } from "next/cache";
import { ACCOUNT_KINDS, CAN, isBrand } from "@/lib/constants";
import type { AccountKind, ActionResult } from "@/lib/types";
import { branchFor, dbError, deny, getActor, num, str } from "./_shared";

function revalidate() {
  revalidatePath("/dashboard/accounts");
  revalidatePath("/dashboard/orders", "layout");
}

/** Create or update a trade account (dealer, installer, EPC firm or end customer). */
export async function saveAccount(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, CAN.trade);
  if (denied) return denied;

  const id = str(formData.get("id"));
  const name = str(formData.get("name"));
  const kind = (str(formData.get("kind")) ?? "dealer") as AccountKind;
  const brand = str(formData.get("brand")) ?? "ae_solar";
  if (!name) return { ok: false, error: "Account name is required." };
  if (!ACCOUNT_KINDS.some((k) => k.value === kind)) return { ok: false, error: "Select an account type." };
  if (!isBrand(brand)) return { ok: false, error: "Select a company." };

  const credit_days = num(formData.get("credit_days")) ?? 0;
  const credit_limit_pkr = num(formData.get("credit_limit_pkr")) ?? 0;
  if (!Number.isInteger(credit_days) || credit_days < 0 || credit_days > 365)
    return { ok: false, error: "Credit days must be a whole number from 0 to 365." };
  if (credit_limit_pkr < 0) return { ok: false, error: "Credit limit cannot be negative." };

  const fields = {
    name,
    kind,
    brand,
    contact_person: str(formData.get("contact_person")),
    phone: str(formData.get("phone")),
    email: str(formData.get("email")),
    city: str(formData.get("city")),
    address: str(formData.get("address")),
    ntn: str(formData.get("ntn")),
    credit_days,
    credit_limit_pkr,
    notes: str(formData.get("notes")),
  };

  if (id) {
    const { data, error } = await supabase.from("accounts").update(fields).eq("id", id).select("id");
    if (error) return dbError(error);
    if (!data?.length) return { ok: false, error: "Account not found or not editable." };
    revalidate();
    return { ok: true, id, message: "Account updated" };
  }

  const branch_id = branchFor(profile!, formData.get("branch_id"));
  if (!branch_id) return { ok: false, error: "Select a branch." };
  const { data, error } = await supabase
    .from("accounts")
    .insert({ ...fields, branch_id, assigned_to: profile!.id })
    .select("id")
    .single();
  if (error) return dbError(error);
  revalidate();
  return { ok: true, id: data.id, message: "Account created" };
}

export async function setAccountActive(id: string, active: boolean): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, CAN.trade);
  if (denied) return denied;
  const { data, error } = await supabase.from("accounts").update({ is_active: active }).eq("id", id).select("id");
  if (error) return dbError(error);
  if (!data?.length) return { ok: false, error: "Account not found or not editable." };
  revalidate();
  return { ok: true, message: active ? "Account reactivated" : "Account deactivated (no new orders)" };
}
