export type AppRole =
  | "super_admin"
  | "branch_manager"
  | "sales_exec"
  | "engineer"
  | "net_metering_coord"
  | "support_agent";

/** The two companies sharing this CRM: AE Power (solar EPC) and AE Solar (Huawei trading). */
export type Brand = "ae_power" | "ae_solar";

export type LeadStage =
  | "new_inquiry"
  | "site_survey_scheduled"
  | "survey_completed"
  | "proposal_sent"
  | "negotiation"
  | "closed_won"
  | "lost";

export type Disco = "LESCO" | "IESCO" | "GEPCO" | "K-Electric";
export type ConnectionType = "residential" | "commercial" | "industrial" | "agricultural";
export type RoofType = "rcc_flat" | "metal_sheet" | "tile" | "ground_mount" | "carport";
export type SurveyStatus = "scheduled" | "completed" | "cancelled";
export type EquipmentType = "panel" | "inverter" | "battery" | "ev_charger" | "accessory";
export type ProposalStatus = "draft" | "sent" | "accepted" | "rejected";
export type InstallationStage =
  | "material_procurement"
  | "structure_installation"
  | "panel_mounting"
  | "electrical_wiring"
  | "inverter_commissioning"
  | "handover";
export type NetMeteringStage =
  | "application_submitted"
  | "technical_feasibility"
  | "demand_notice_paid"
  | "agreement_license"
  | "green_meter_installed";
export type TicketCategory =
  | "grid_over_voltage"
  | "inverter_error"
  | "zero_export"
  | "wifi_offline"
  | "amc_cleaning"
  | "fusionsolar_alarm"
  | "warranty_rma";
export type TicketPriority = "low" | "medium" | "high" | "critical";
export type TicketStatus = "open" | "assigned" | "in_progress" | "resolved" | "closed";

export interface Branch {
  id: number;
  code: string;
  name: string;
  city: string;
  disco: Disco;
  address: string | null;
  phone: string | null;
}

export interface Profile {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  role: AppRole;
  branch_id: number | null;
  is_active: boolean;
}

export interface Lead {
  id: string;
  brand: Brand;
  branch_id: number;
  customer_name: string;
  phone: string;
  email: string | null;
  address: string | null;
  city: string | null;
  disco: Disco;
  utility_ref: string | null;
  connection_type: ConnectionType;
  sanctioned_load_kw: number | null;
  monthly_bill_pkr: number | null;
  estimated_value_pkr: number;
  stage: LeadStage;
  stage_changed_at: string;
  source: string | null;
  lost_reason: string | null;
  notes: string | null;
  assigned_to: string | null;
  created_at: string;
}

export type FollowUpKind = "call" | "whatsapp" | "visit" | "meeting" | "email";

export interface FollowUp {
  id: string;
  lead_id: string;
  branch_id: number;
  kind: FollowUpKind;
  due_at: string;
  note: string | null;
  assigned_to: string | null;
  done_at: string | null;
  outcome: string | null;
  done_by: string | null;
  created_by: string | null;
  created_at: string;
}

export interface SiteSurvey {
  id: string;
  lead_id: string;
  branch_id: number;
  status: SurveyStatus;
  scheduled_at: string | null;
  surveyor_id: string | null;
  roof_type: RoofType | null;
  shadow_free_sqft: number | null;
  azimuth_deg: number | null;
  tilt_deg: number | null;
  dc_cable_run_m: number | null;
  earthing_feasible: boolean | null;
  earthing_notes: string | null;
  structure_notes: string | null;
  roof_photo_paths: string[];
  sld_path: string | null;
  engineering_signoff: boolean;
  signed_off_by: string | null;
  signed_off_at: string | null;
}

export interface Equipment {
  id: string;
  type: EquipmentType;
  brand: string;
  model: string;
  rated_w: number | null;
  capacity_kw: number | null;
  capacity_kwh: number | null;
  is_hybrid: boolean;
  unit_price_pkr: number;
  warranty_years: number;
  tier: string | null;
  is_active: boolean;
  /** Low-stock alert threshold (0 = no alert). */
  reorder_level: number;
}

export interface Proposal {
  id: string;
  brand: Brand;
  proposal_no: string;
  lead_id: string;
  branch_id: number;
  status: ProposalStatus;
  tariff_pkr_per_kwh: number;
  monthly_units_kwh: number;
  system_kw: number;
  panel_id: string | null;
  panel_qty: number;
  inverter_id: string | null;
  inverter_qty: number;
  battery_id: string | null;
  battery_qty: number;
  structure_cost_pkr: number;
  bos_cost_pkr: number;
  installation_cost_pkr: number;
  net_metering_cost_pkr: number;
  discount_pkr: number;
  subtotal_pkr: number;
  total_pkr: number;
  annual_generation_kwh: number;
  annual_savings_pkr: number;
  payback_years: number;
  roi_25y_pct: number;
  valid_until: string;
  notes: string | null;
  created_at: string;
}

export interface Project {
  id: string;
  brand: Brand;
  project_no: string;
  lead_id: string | null;
  proposal_id: string | null;
  branch_id: number;
  customer_name: string;
  phone: string | null;
  site_address: string | null;
  disco: Disco;
  utility_ref: string | null;
  system_kw: number;
  installation_stage: InstallationStage;
  install_stage_entered_at: string;
  net_metering_stage: NetMeteringStage | null;
  nm_stage_entered_at: string | null;
  engineer_id: string | null;
  coordinator_id: string | null;
  start_date: string;
  commissioned_at: string | null;
  created_at: string;
}

export interface EquipmentUnit {
  id: string;
  brand: Brand;
  /** Installed on an AE Power project, or sold on an AE Solar order (exactly one). */
  project_id: string | null;
  sales_order_id: string | null;
  warranty_extended: boolean;
  branch_id: number;
  equipment_id: string;
  serial_no: string;
  batch_no: string | null;
  installed_on: string;
  warranty_expires_on: string;
  notes: string | null;
}

export interface Ticket {
  id: string;
  brand: Brand;
  ticket_no: string;
  branch_id: number;
  project_id: string | null;
  customer_name: string;
  phone: string | null;
  unit_id: string | null;
  category: TicketCategory;
  priority: TicketPriority;
  status: TicketStatus;
  description: string | null;
  assigned_to: string | null;
  sla_due_at: string;
  resolved_at: string | null;
  resolution_notes: string | null;
  created_at: string;
}

export type AccountKind = "dealer" | "installer" | "epc" | "end_user";

export interface Account {
  id: string;
  brand: Brand;
  branch_id: number;
  name: string;
  kind: AccountKind;
  contact_person: string | null;
  phone: string | null;
  email: string | null;
  city: string | null;
  address: string | null;
  ntn: string | null;
  credit_days: number;
  credit_limit_pkr: number;
  notes: string | null;
  assigned_to: string | null;
  is_active: boolean;
  /** The lead this account was converted from, if any. */
  lead_id: string | null;
  created_at: string;
}

export type OrderStatus = "quotation" | "confirmed" | "dispatched" | "delivered" | "cancelled";

export interface SalesOrder {
  id: string;
  order_no: string;
  brand: Brand;
  branch_id: number;
  account_id: string;
  status: OrderStatus;
  subtotal_pkr: number;
  discount_pkr: number;
  total_pkr: number;
  paid_pkr: number;
  valid_until: string;
  notes: string | null;
  cancel_reason: string | null;
  confirmed_at: string | null;
  dispatched_at: string | null;
  delivered_at: string | null;
  cancelled_at: string | null;
  created_by: string | null;
  created_at: string;
}

export interface SalesOrderItem {
  id: string;
  order_id: string;
  branch_id: number;
  equipment_id: string;
  qty: number;
  unit_price_pkr: number;
  line_total_pkr: number;
}

export type StockMoveKind = "receipt" | "sale" | "adjustment" | "transfer_in" | "transfer_out";

export interface StockMovement {
  id: number;
  branch_id: number;
  equipment_id: string;
  qty_change: number;
  kind: StockMoveKind;
  order_id: string | null;
  transfer_id: string | null;
  note: string | null;
  created_by: string | null;
  created_at: string;
}

export type ActionResult = { ok: true; message?: string; id?: string } | { ok: false; error: string };
