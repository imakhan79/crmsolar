"use server";

import { revalidatePath } from "next/cache";
import { CAN, FOLLOWUP_KINDS } from "@/lib/constants";
import type { ActionResult, FollowUp, FollowUpKind } from "@/lib/types";
import { dbError, deny, getActor, pktDateTime, str } from "./_shared";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function revalidate() {
  // The sidebar's due-count badge lives in the dashboard layout.
  revalidatePath("/dashboard", "layout");
}

function readKind(v: FormDataEntryValue | null): FollowUpKind | null {
  const k = str(v) as FollowUpKind | null;
  return k && FOLLOWUP_KINDS.some((x) => x.value === k) ? k : null;
}

export async function createFollowUp(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, CAN.followUps);
  if (denied) return denied;

  const lead_id = str(formData.get("lead_id"));
  const kind = readKind(formData.get("kind"));
  const due_at = pktDateTime(formData.get("due_at"));
  const note = str(formData.get("note"));
  const assigned_to = str(formData.get("assigned_to")) ?? profile!.id;
  if (!lead_id || !UUID.test(lead_id)) return { ok: false, error: "Lead missing." };
  if (!kind) return { ok: false, error: "Choose a follow-up type." };
  if (!due_at) return { ok: false, error: "Choose a date and time." };
  if (!UUID.test(assigned_to)) return { ok: false, error: "Choose who will follow up." };
  if (note && note.length > 1000) return { ok: false, error: "Note is too long (1000 characters max)." };

  // branch_id is overwritten from the lead by a database trigger; 0 is a placeholder.
  const { error } = await supabase.from("follow_ups").insert({ lead_id, kind, due_at, note, assigned_to, branch_id: 0 });
  if (error) return dbError(error);
  revalidate();
  return { ok: true, message: "Follow-up scheduled" };
}

/** Mark done with an outcome, optionally scheduling the next follow-up in the same step. */
export async function completeFollowUp(
  id: string,
  outcome: string,
  next?: { kind: string; due_at: string; note?: string }
): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, CAN.followUps);
  if (denied) return denied;
  if (!UUID.test(id)) return { ok: false, error: "Follow-up not found." };
  const text = outcome.trim();
  if (!text) return { ok: false, error: "Write what happened (the outcome)." };
  if (text.length > 1000) return { ok: false, error: "Outcome is too long (1000 characters max)." };

  let nextRow: { kind: FollowUpKind; due_at: string; note: string | null } | null = null;
  if (next) {
    const kind = readKind(next.kind);
    const due_at = pktDateTime(next.due_at);
    if (!kind || !due_at) return { ok: false, error: "Choose a type, date and time for the next follow-up." };
    nextRow = { kind, due_at, note: next.note?.trim() || null };
  }

  const { data, error } = await supabase
    .from("follow_ups")
    .update({ done_at: new Date().toISOString(), outcome: text })
    .eq("id", id)
    .is("done_at", null)
    .select("lead_id, assigned_to")
    .maybeSingle();
  if (error) return dbError(error);
  if (!data) return { ok: false, error: "This follow-up was already completed or you can't edit it." };

  if (nextRow) {
    const { error: e2 } = await supabase
      .from("follow_ups")
      .insert({ ...nextRow, lead_id: data.lead_id, assigned_to: data.assigned_to ?? profile!.id, branch_id: 0 });
    if (e2) return dbError(e2);
  }
  revalidate();
  return { ok: true, message: nextRow ? "Done · next follow-up scheduled" : "Follow-up completed" };
}

export async function rescheduleFollowUp(id: string, due: string): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, CAN.followUps);
  if (denied) return denied;
  const due_at = pktDateTime(due);
  if (!UUID.test(id) || !due_at) return { ok: false, error: "Choose a valid date and time." };
  const { data, error } = await supabase.from("follow_ups").update({ due_at }).eq("id", id).is("done_at", null).select("id");
  if (error) return dbError(error);
  if (!data?.length) return { ok: false, error: "This follow-up can't be changed." };
  revalidate();
  return { ok: true, message: "Rescheduled" };
}

export async function deleteFollowUp(id: string): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, CAN.followUps);
  if (denied) return denied;
  if (!UUID.test(id)) return { ok: false, error: "Follow-up not found." };
  const { data, error } = await supabase.from("follow_ups").delete().eq("id", id).select("id");
  if (error) return dbError(error);
  if (!data?.length) return { ok: false, error: "Only open follow-ups you created (or a manager) can be removed." };
  revalidate();
  return { ok: true, message: "Follow-up removed" };
}

/** Records a WhatsApp message sent from the CRM in the lead's activity history. */
export async function logWhatsApp(leadId: string, label: string, message: string): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  if (!profile || !CAN.followUps.includes(profile.role)) return { ok: true }; // nothing to log for this role
  if (!UUID.test(leadId)) return { ok: false, error: "Lead not found." };
  const now = new Date().toISOString();
  const { error } = await supabase.from("follow_ups").insert({
    lead_id: leadId,
    kind: "whatsapp",
    due_at: now,
    done_at: now,
    note: `WhatsApp: ${label.slice(0, 80)}`,
    outcome: message.slice(0, 1000),
    assigned_to: profile.id,
    branch_id: 0,
  });
  if (error) return dbError(error);
  revalidate();
  return { ok: true };
}

export type ActivityRow = FollowUp & { assignee: string | null; doneBy: string | null };

/** Full follow-up history for one lead (RLS limits it to leads the user can see). */
export async function getLeadActivity(leadId: string): Promise<{ ok: true; rows: ActivityRow[] } | { ok: false; error: string }> {
  const { supabase, profile } = await getActor();
  if (!profile?.is_active) return { ok: false, error: "You are not signed in." };
  if (!UUID.test(leadId)) return { ok: false, error: "Lead not found." };
  const [{ data, error }, { data: people }] = await Promise.all([
    supabase.from("follow_ups").select("*").eq("lead_id", leadId).order("due_at", { ascending: false }).limit(100),
    supabase.from("profiles").select("id, full_name"),
  ]);
  if (error) return dbError(error) as { ok: false; error: string };
  const names = new Map((people ?? []).map((p) => [p.id, p.full_name as string]));
  return {
    ok: true,
    rows: ((data ?? []) as FollowUp[]).map((r) => ({
      ...r,
      assignee: r.assigned_to ? names.get(r.assigned_to) ?? null : null,
      doneBy: r.done_by ? names.get(r.done_by) ?? null : null,
    })),
  };
}
