import type {
  AccountKind,
  AmcVisitStatus,
  AppRole,
  Brand,
  EquipmentType,
  OrderStatus,
  PaymentMethod,
  PoStatus,
  ProjectPaymentStage,
  StockMoveKind,
  ConnectionType,
  Disco,
  FollowUpKind,
  InstallationStage,
  LeadStage,
  NetMeteringStage,
  RoofType,
  TicketCategory,
  TicketPriority,
  TicketStatus,
} from "./types";

export const BRANCHES = [
  { id: 1, code: "LHR", city: "Lahore", disco: "LESCO" },
  { id: 2, code: "ISB", city: "Islamabad", disco: "IESCO" },
  { id: 3, code: "GRW", city: "Gujranwala", disco: "GEPCO" },
  { id: 4, code: "KHI", city: "Karachi", disco: "K-Electric" },
] as const satisfies readonly { id: number; code: string; city: string; disco: Disco }[];

export const branchName = (id: number | null | undefined) =>
  BRANCHES.find((b) => b.id === id)?.city ?? "All branches";

/** Company profiles printed on quotations and shown across the CRM. */
export const BRANDS = [
  {
    id: "ae_power",
    code: "power",
    name: "AE Power",
    short: "Power",
    business: "Solar EPC · installation & net metering",
    website: "aepower.pk",
    email: "info@aepower.pk",
    phone: "0304-111-0767",
    tagline: "Powering Pakistan Since 2012",
    quotePrefix: "AEP",
  },
  {
    id: "ae_solar",
    code: "solar",
    name: "AE Solar",
    short: "Solar",
    business: "Huawei inverters, BESS & EV chargers",
    website: "aesolar.pk",
    email: "info@aesolar.pk",
    phone: "+92 321 111 8273",
    tagline: "Huawei Valuable Partner",
    quotePrefix: "AES",
  },
] as const satisfies readonly {
  id: Brand;
  code: string;
  name: string;
  short: string;
  business: string;
  website: string;
  email: string;
  phone: string;
  tagline: string;
  quotePrefix: string;
}[];

export const brandInfo = (id: Brand) => BRANDS.find((b) => b.id === id) ?? BRANDS[0];
export const brandName = (id: Brand | null | undefined) => (id ? brandInfo(id).name : "Both companies");
export const isBrand = (v: unknown): v is Brand => BRANDS.some((b) => b.id === v);

/** Brand for a ?brand= code (power, solar), or null for both. Any role may filter by company. */
export function brandFromCode(requested?: string | string[]): Brand | null {
  const code = Array.isArray(requested) ? requested[0] : requested;
  return BRANDS.find((b) => b.code === code)?.id ?? null;
}

export const ROLE_LABELS: Record<AppRole, string> = {
  super_admin: "Super Admin",
  branch_manager: "Branch Manager",
  sales_exec: "Sales Executive",
  engineer: "Engineer",
  net_metering_coord: "Net Metering Coordinator",
  support_agent: "Support Agent",
};

export const LEAD_STAGES: { value: LeadStage; label: string }[] = [
  { value: "new_inquiry", label: "New Inquiry" },
  { value: "site_survey_scheduled", label: "Site Survey Scheduled" },
  { value: "survey_completed", label: "Survey Completed" },
  { value: "proposal_sent", label: "Proposal Sent" },
  { value: "negotiation", label: "Negotiation" },
  { value: "closed_won", label: "Closed-Won" },
  { value: "lost", label: "Lost" },
];
export const leadStageLabel = (s: LeadStage) => LEAD_STAGES.find((x) => x.value === s)?.label ?? s;

export const DISCOS: Disco[] = ["LESCO", "IESCO", "GEPCO", "K-Electric"];

export const CONNECTION_TYPES: { value: ConnectionType; label: string }[] = [
  { value: "residential", label: "Residential" },
  { value: "commercial", label: "Commercial" },
  { value: "industrial", label: "Industrial" },
  { value: "agricultural", label: "Agricultural" },
];

export const ROOF_TYPES: { value: RoofType; label: string }[] = [
  { value: "rcc_flat", label: "RCC Flat Roof" },
  { value: "metal_sheet", label: "Metal Sheet / Shed" },
  { value: "tile", label: "Tile / Sloped" },
  { value: "ground_mount", label: "Ground Mount" },
  { value: "carport", label: "Carport" },
];

export const INSTALLATION_STAGES: { value: InstallationStage; label: string }[] = [
  { value: "material_procurement", label: "Material Procurement" },
  { value: "structure_installation", label: "Structure Installation" },
  { value: "panel_mounting", label: "Panel Mounting" },
  { value: "electrical_wiring", label: "Electrical & DC/AC Wiring" },
  { value: "inverter_commissioning", label: "Inverter Commissioning" },
  { value: "handover", label: "Handover" },
];

export const NET_METERING_STAGES: { value: NetMeteringStage; label: string }[] = [
  { value: "application_submitted", label: "Application Submitted" },
  { value: "technical_feasibility", label: "Technical Feasibility" },
  { value: "demand_notice_paid", label: "Demand Notice Paid" },
  { value: "agreement_license", label: "Agreement & License" },
  { value: "green_meter_installed", label: "Green Meter Installed" },
];

export const NM_BOTTLENECK_DAYS = 14;

export const TICKET_CATEGORIES: { value: TicketCategory; label: string }[] = [
  { value: "grid_over_voltage", label: "Grid Over-Voltage" },
  { value: "inverter_error", label: "Inverter Error" },
  { value: "zero_export", label: "Zero Export" },
  { value: "wifi_offline", label: "Wi-Fi Offline" },
  { value: "amc_cleaning", label: "AMC Cleaning" },
  { value: "fusionsolar_alarm", label: "FusionSolar Alarm" },
  { value: "warranty_rma", label: "Warranty Replacement (RMA)" },
];

export const TICKET_PRIORITIES: { value: TicketPriority; label: string; slaHours: number }[] = [
  { value: "critical", label: "Critical", slaHours: 8 },
  { value: "high", label: "High", slaHours: 24 },
  { value: "medium", label: "Medium", slaHours: 48 },
  { value: "low", label: "Low", slaHours: 72 },
];

export const TICKET_STATUSES: { value: TicketStatus; label: string }[] = [
  { value: "open", label: "Open" },
  { value: "assigned", label: "Assigned" },
  { value: "in_progress", label: "In Progress" },
  { value: "resolved", label: "Resolved" },
  { value: "closed", label: "Closed" },
];

export const OPEN_TICKET_STATUSES: TicketStatus[] = ["open", "assigned", "in_progress"];

export const labelOf = <T extends string>(list: { value: T; label: string }[], v: T | null | undefined) =>
  list.find((x) => x.value === v)?.label ?? (v ?? "—");

/** Roles allowed to perform each kind of write (mirrors RLS; RLS is the source of truth). */
export const FOLLOWUP_KINDS: { value: FollowUpKind; label: string }[] = [
  { value: "call", label: "Call" },
  { value: "whatsapp", label: "WhatsApp" },
  { value: "visit", label: "Site visit" },
  { value: "meeting", label: "Meeting" },
  { value: "email", label: "Email" },
];

export const EQUIPMENT_TYPES: { value: EquipmentType; label: string; plural: string }[] = [
  { value: "panel", label: "Panel", plural: "Panels" },
  { value: "inverter", label: "Inverter", plural: "Inverters" },
  { value: "battery", label: "Battery (BESS)", plural: "Batteries" },
  { value: "ev_charger", label: "EV Charger", plural: "EV Chargers" },
  { value: "accessory", label: "Accessory", plural: "Accessories" },
];

export const ACCOUNT_KINDS: { value: AccountKind; label: string }[] = [
  { value: "dealer", label: "Dealer" },
  { value: "installer", label: "Installer" },
  { value: "epc", label: "EPC company" },
  { value: "end_user", label: "End customer" },
];

export const ORDER_STATUSES: { value: OrderStatus; label: string }[] = [
  { value: "quotation", label: "Quotation" },
  { value: "confirmed", label: "Confirmed" },
  { value: "dispatched", label: "Dispatched" },
  { value: "delivered", label: "Delivered" },
  { value: "cancelled", label: "Cancelled" },
];
export const OPEN_ORDER_STATUSES: OrderStatus[] = ["quotation", "confirmed", "dispatched"];

export const STOCK_MOVE_KINDS: { value: StockMoveKind; label: string }[] = [
  { value: "receipt", label: "Received" },
  { value: "sale", label: "Sold" },
  { value: "adjustment", label: "Adjustment" },
  { value: "transfer_in", label: "Transfer in" },
  { value: "transfer_out", label: "Transfer out" },
  { value: "return", label: "Returned by buyer" },
];

export const PAYMENT_METHODS: { value: PaymentMethod; label: string }[] = [
  { value: "bank_transfer", label: "Bank transfer" },
  { value: "cash", label: "Cash" },
  { value: "cheque", label: "Cheque" },
  { value: "online", label: "Online / wallet" },
];

export const PROJECT_PAYMENT_STAGES: { value: ProjectPaymentStage; label: string }[] = [
  { value: "advance", label: "Advance" },
  { value: "installation", label: "On installation" },
  { value: "net_metering", label: "On net metering" },
  { value: "final", label: "Final payment" },
  { value: "other", label: "Other" },
];

export const PO_STATUSES: { value: PoStatus; label: string }[] = [
  { value: "draft", label: "Draft" },
  { value: "ordered", label: "Ordered" },
  { value: "partially_received", label: "Part received" },
  { value: "received", label: "Received" },
  { value: "cancelled", label: "Cancelled" },
];
export const OPEN_PO_STATUSES: PoStatus[] = ["draft", "ordered", "partially_received"];

export const AMC_VISIT_STATUSES: { value: AmcVisitStatus; label: string }[] = [
  { value: "scheduled", label: "Scheduled" },
  { value: "done", label: "Done" },
  { value: "skipped", label: "Skipped" },
];
/** Contracts ending within this many days show as due for renewal. */
export const AMC_RENEWAL_DAYS = 45;

/** What the buyer still owes on a confirmed or later order (negative: a refund is due). */
export const orderBalance = (o: { total_pkr: number; paid_pkr: number; returned_pkr?: number | null }) =>
  Number(o.total_pkr) - Number(o.returned_pkr ?? 0) - Number(o.paid_pkr);

/** AE Solar warranty: basic term from the catalog, extendable to this many years in total. */
export const EXTENDED_WARRANTY_YEARS = 10;

export const CAN = {
  editLeads: ["super_admin", "branch_manager", "sales_exec"] as AppRole[],
  followUps: ["super_admin", "branch_manager", "sales_exec", "engineer"] as AppRole[],
  editSurveys: ["super_admin", "branch_manager", "sales_exec", "engineer"] as AppRole[],
  signOffSurvey: ["super_admin", "branch_manager", "engineer"] as AppRole[],
  editProposals: ["super_admin", "branch_manager", "sales_exec", "engineer"] as AppRole[],
  editProjects: ["super_admin", "branch_manager", "engineer", "net_metering_coord"] as AppRole[],
  editWarranty: ["super_admin", "branch_manager", "engineer"] as AppRole[],
  createTickets: ["super_admin", "branch_manager", "support_agent", "engineer", "sales_exec"] as AppRole[],
  editTickets: ["super_admin", "branch_manager", "support_agent", "engineer"] as AppRole[],
  /** Accounts, sales orders, payments, dispatch and sale serials. */
  trade: ["super_admin", "branch_manager", "sales_exec"] as AppRole[],
  /** Stock receipts, adjustments and transfers. */
  stock: ["super_admin", "branch_manager"] as AppRole[],
  /** Who changed what (super admins: everything; managers: their branch). */
  audit: ["super_admin", "branch_manager"] as AppRole[],
  /** Reports across sales, collections, receivables and stock. */
  reports: ["super_admin", "branch_manager"] as AppRole[],
  /** Suppliers, purchase orders and receiving goods against them (supplier costs stay with managers). */
  purchasing: ["super_admin", "branch_manager"] as AppRole[],
  /** Sell, edit, renew and cancel AMC contracts (mirrors RLS). */
  amc: ["super_admin", "branch_manager", "sales_exec", "support_agent"] as AppRole[],
  /** Run AMC visits: assign, reschedule, complete, skip. */
  amcVisits: ["super_admin", "branch_manager", "support_agent", "engineer"] as AppRole[],
  /** Customer receipts against installation projects. */
  projectPayments: ["super_admin", "branch_manager", "sales_exec"] as AppRole[],
};
