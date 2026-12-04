/**
 * WhatsApp click-to-chat (wa.me). Opens the staff member's own WhatsApp / WhatsApp Business
 * with the customer's chat and a pre-filled message they can edit before sending.
 * No Meta API account needed; nothing is sent until the staff member presses send.
 */

import { brandInfo } from "@/lib/constants";
import type { Brand } from "@/lib/types";

/** Pakistani numbers in any common format -> international digits (e.g. 923332145678). */
export function toWhatsAppNumber(phone: string | null | undefined): string | null {
  if (!phone) return null;
  let d = phone.replace(/[^\d+]/g, "");
  if (d.startsWith("+")) d = d.slice(1);
  else if (d.startsWith("00")) d = d.slice(2);
  else if (d.startsWith("0")) d = `92${d.slice(1)}`;
  else if (/^3\d{9}$/.test(d)) d = `92${d}`;
  d = d.replace(/\D/g, "");
  return /^\d{10,15}$/.test(d) ? d : null;
}

export function whatsAppUrl(phone: string, message: string) {
  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
}

export type WaContext = "lead" | "quotation" | "ticket" | "order" | "account";

export interface WaVars {
  name: string;
  /** Company the message is sent on behalf of (defaults to AE Power). */
  brand?: Brand;
  agent?: string;
  proposalNo?: string;
  systemKw?: string;
  total?: string;
  savings?: string;
  payback?: string;
  ticketNo?: string;
  issue?: string;
  orderNo?: string;
  balance?: string;
  validUntil?: string;
}

export interface WaTemplate {
  id: string;
  label: string;
  context: WaContext;
  build: (v: WaVars) => string;
}

const company = (v: WaVars) => brandInfo(v.brand ?? "ae_power");
const SIGN = (v: WaVars) => `\n\n${company(v).name} · ${company(v).tagline}\n${company(v).website}`;
const hello = (v: WaVars) =>
  `Assalam-o-Alaikum ${v.name}, this is ${v.agent ? `${v.agent} from ` : ""}${company(v).name}.`;

export const WA_TEMPLATES: WaTemplate[] = [
  {
    id: "order_quote",
    label: "Send quotation",
    context: "order",
    build: (v) =>
      `${hello(v)} Here is your quotation ${v.orderNo ?? ""} for ${v.total ?? "—"}${v.validUntil ? `, valid until ${v.validUntil}` : ""}. We'll share the full document here. Reply to confirm or ask about availability.${SIGN(v)}`,
  },
  {
    id: "order_confirmed",
    label: "Order confirmed",
    context: "order",
    build: (v) =>
      `${hello(v)} Thank you, your order ${v.orderNo ?? ""} (${v.total ?? "—"}) is confirmed. We'll let you know as soon as it is dispatched.${SIGN(v)}`,
  },
  {
    id: "order_dispatched",
    label: "Dispatched",
    context: "order",
    build: (v) =>
      `${hello(v)} Your order ${v.orderNo ?? ""} has been dispatched. Please check the serial numbers on delivery and register the equipment on FusionSolar.${SIGN(v)}`,
  },
  {
    id: "payment_reminder",
    label: "Payment reminder",
    context: "order",
    build: (v) =>
      `${hello(v)} A friendly reminder that ${v.balance ?? "a balance"} is outstanding on order ${v.orderNo ?? ""}. Please share the payment details once transferred.${SIGN(v)}`,
  },
  {
    id: "trade_intro",
    label: "Introduce products",
    context: "account",
    build: (v) =>
      `${hello(v)} We stock Huawei SUN2000 inverters, LUNA2000 batteries, EV chargers and accessories, with dealer pricing and warranty support. What are you looking for this month?${SIGN(v)}`,
  },
  {
    id: "intro",
    label: "First contact",
    context: "lead",
    build: (v) =>
      `${hello(v)} Thank you for your interest in solar. When is a good time to talk about your electricity bill and the right system for your home or business?${SIGN(v)}`,
  },
  {
    id: "survey",
    label: "Book a site survey",
    context: "lead",
    build: (v) =>
      `${hello(v)} We'd like to arrange a free site survey of your roof. Please share a suitable day and time, and send your location pin.${SIGN(v)}`,
  },
  {
    id: "documents",
    label: "Request documents",
    context: "lead",
    build: (v) =>
      `${hello(v)} To prepare your quotation and net metering file, please send:\n• Latest electricity bill (all pages)\n• CNIC copy (front and back)\n• Property ownership document${SIGN(v)}`,
  },
  {
    id: "proposal_followup",
    label: "Follow up on quotation",
    context: "lead",
    build: (v) =>
      `${hello(v)} Just following up on the solar quotation we shared. Do you have any questions? We're happy to walk you through the savings, financing and net metering process.${SIGN(v)}`,
  },
  {
    id: "quote_summary",
    label: "Send quotation summary",
    context: "quotation",
    build: (v) =>
      `${hello(v)} Here is a summary of your solar quotation ${v.proposalNo ?? ""}:\n• System size: ${v.systemKw ?? "—"} kWp\n• Total price: ${v.total ?? "—"}\n• Estimated yearly savings: ${v.savings ?? "—"}\n• Payback: about ${v.payback ?? "—"} years\n\nWe'll share the full PDF here. Reply with any questions.${SIGN(v)}`,
  },
  {
    id: "quote_followup",
    label: "Follow up on quotation",
    context: "quotation",
    build: (v) =>
      `${hello(v)} Following up on quotation ${v.proposalNo ?? ""}. Would you like to go ahead, or should we adjust the system size or panels? We can also arrange a call with our engineer.${SIGN(v)}`,
  },
  {
    id: "ticket_ack",
    label: "Complaint received",
    context: "ticket",
    build: (v) =>
      `${hello(v)} We've received your complaint ${v.ticketNo ?? ""}${v.issue ? ` (${v.issue})` : ""}. Our support team is on it and will update you shortly.${SIGN(v)}`,
  },
  {
    id: "ticket_visit",
    label: "Engineer visit",
    context: "ticket",
    build: (v) =>
      `${hello(v)} Our engineer will visit for ticket ${v.ticketNo ?? ""}. Please make sure we can reach the inverter and the panels.${SIGN(v)}`,
  },
  {
    id: "ticket_resolved",
    label: "Issue resolved",
    context: "ticket",
    build: (v) =>
      `${hello(v)} Your support ticket ${v.ticketNo ?? ""} has been resolved. Please let us know if everything is working well.${SIGN(v)}`,
  },
];
