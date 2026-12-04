"use server";

import { revalidatePath } from "next/cache";
import { CAN, isBrand, TICKET_CATEGORIES, TICKET_PRIORITIES, TICKET_STATUSES } from "@/lib/constants";
import type { ActionResult, TicketCategory, TicketPriority, TicketStatus } from "@/lib/types";
import { branchFor, dbError, deny, getActor, str } from "./_shared";

function revalidate() {
  revalidatePath("/dashboard/support");
  revalidatePath("/dashboard");
}

export async function createTicket(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, CAN.createTickets);
  if (denied) return denied;

  const category = str(formData.get("category")) as TicketCategory | null;
  const priority = (str(formData.get("priority")) ?? "medium") as TicketPriority;
  if (!category || !TICKET_CATEGORIES.some((c) => c.value === category)) return { ok: false, error: "Select a category." };
  if (!TICKET_PRIORITIES.some((p) => p.value === priority)) return { ok: false, error: "Invalid priority." };

  let project_id = str(formData.get("project_id"));
  let branch_id = branchFor(profile!, formData.get("branch_id"));
  let customer_name = str(formData.get("customer_name"));
  let phone = str(formData.get("phone"));
  // Walk-ins choose a company; a linked project overrides it (enforced by a database trigger too).
  const brand = str(formData.get("brand")) ?? "ae_power";
  if (!isBrand(brand)) return { ok: false, error: "Select a company." };

  // A serial number pins the exact unit; its project or sale fills in the customer and branch.
  const serial = str(formData.get("serial_no"))?.toUpperCase() ?? null;
  let unit_id: string | null = null;
  if (serial) {
    const { data: unit } = await supabase
      .from("equipment_units")
      .select("id, branch_id, project_id, order:sales_orders(account:accounts(name, phone))")
      .eq("serial_no", serial)
      .maybeSingle();
    if (!unit) return { ok: false, error: `Serial ${serial} is not in the Warranty Vault.` };
    unit_id = unit.id;
    branch_id = unit.branch_id;
    project_id = project_id ?? unit.project_id;
    const account = (unit.order as unknown as { account: { name: string; phone: string | null } | null } | null)?.account;
    customer_name = customer_name ?? account?.name ?? null;
    phone = phone ?? account?.phone ?? null;
  }

  if (project_id) {
    const { data: project } = await supabase
      .from("projects")
      .select("branch_id, customer_name, phone")
      .eq("id", project_id)
      .single();
    if (!project) return { ok: false, error: "Project not found." };
    if (unit_id && branch_id !== project.branch_id) return { ok: false, error: "That serial belongs to another branch's project." };
    branch_id = project.branch_id;
    customer_name = customer_name ?? project.customer_name;
    phone = phone ?? project.phone;
  }
  if (!branch_id) return { ok: false, error: "Select a branch." };
  if (!customer_name) return { ok: false, error: "Customer name is required." };

  const assigned_to = str(formData.get("assigned_to"));
  const { data, error } = await supabase
    .from("tickets")
    .insert({
      brand,
      branch_id,
      project_id,
      unit_id,
      customer_name,
      phone,
      category,
      priority,
      description: str(formData.get("description")),
      assigned_to,
    })
    .select("id, ticket_no")
    .single();
  if (error) return dbError(error);
  revalidate();
  return { ok: true, id: data.id, message: `Ticket ${data.ticket_no} created` };
}

export async function assignTicket(id: string, assigneeId: string | null): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, CAN.editTickets);
  if (denied) return denied;

  const { data, error } = await supabase
    .from("tickets")
    .update({ assigned_to: assigneeId, ...(assigneeId ? {} : { status: "open" }) })
    .eq("id", id)
    .select("id");
  if (error) return dbError(error);
  if (!data?.length) return { ok: false, error: "Ticket not editable." };
  revalidate();
  return { ok: true, message: assigneeId ? "Technician assigned" : "Unassigned" };
}

export async function updateTicket(
  id: string,
  patch: { status?: TicketStatus; priority?: TicketPriority; resolution_notes?: string }
): Promise<ActionResult> {
  const { supabase, profile } = await getActor();
  const denied = deny(profile, CAN.editTickets);
  if (denied) return denied;
  if (patch.status && !TICKET_STATUSES.some((s) => s.value === patch.status)) return { ok: false, error: "Invalid status" };
  if (patch.priority && !TICKET_PRIORITIES.some((p) => p.value === patch.priority)) return { ok: false, error: "Invalid priority" };

  // Only these three fields are client-editable; SLA and timestamps are derived in the DB.
  const clean: { status?: TicketStatus; priority?: TicketPriority; resolution_notes?: string | null } = {};
  if (patch.status) clean.status = patch.status;
  if (patch.priority) clean.priority = patch.priority;
  if (typeof patch.resolution_notes === "string") clean.resolution_notes = patch.resolution_notes.trim() || null;
  if (!Object.keys(clean).length) return { ok: false, error: "Nothing to update" };
  const { data, error } = await supabase.from("tickets").update(clean).eq("id", id).select("id");
  if (error) return dbError(error);
  if (!data?.length) return { ok: false, error: "Ticket not editable." };
  revalidate();
  return { ok: true, message: "Ticket updated" };
}
