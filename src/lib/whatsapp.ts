/**
 * WhatsApp click-to-chat (wa.me). Opens the staff member's own WhatsApp / WhatsApp Business
 * with the customer's chat and a pre-filled message they can edit before sending.
 * No Meta API account needed; nothing is sent until the staff member presses send.
 */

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

export type WaContext = "lead" | "quotation" | "ticket";

export interface WaVars {
  name: string;
  agent?: string;
  proposalNo?: string;
  systemKw?: string;
  total?: string;
  savings?: string;
  payback?: string;
  ticketNo?: string;
  issue?: string;
}

export interface WaTemplate {
  id: string;
  label: string;
  context: WaContext;
  build: (v: WaVars) => string;
}

const SIGN = "\n\nAE Power · Powering Pakistan Since 2012\naepower.pk";
const hello = (v: WaVars) =>
  `Assalam-o-Alaikum ${v.name},${v.agent ? ` this is ${v.agent} from AE Power.` : " this is AE Power."}`;

export const WA_TEMPLATES: WaTemplate[] = [
  {
    id: "intro",
    label: "First contact",
    context: "lead",
    build: (v) =>
      `${hello(v)} Thank you for your interest in solar. When is a good time to talk about your electricity bill and the right system for your home or business?${SIGN}`,
  },
  {
    id: "survey",
    label: "Book a site survey",
    context: "lead",
    build: (v) =>
      `${hello(v)} We'd like to arrange a free site survey of your roof. Please share a suitable day and time, and send your location pin.${SIGN}`,
  },
  {
    id: "documents",
    label: "Request documents",
    context: "lead",
    build: (v) =>
      `${hello(v)} To prepare your quotation and net metering file, please send:\n• Latest electricity bill (all pages)\n• CNIC copy (front and back)\n• Property ownership document${SIGN}`,
  },
  {
    id: "proposal_followup",
    label: "Follow up on quotation",
    context: "lead",
    build: (v) =>
      `${hello(v)} Just following up on the solar quotation we shared. Do you have any questions? We're happy to walk you through the savings, financing and net metering process.${SIGN}`,
  },
  {
    id: "quote_summary",
    label: "Send quotation summary",
    context: "quotation",
    build: (v) =>
      `${hello(v)} Here is a summary of your solar quotation ${v.proposalNo ?? ""}:\n• System size: ${v.systemKw ?? "—"} kWp\n• Total price: ${v.total ?? "—"}\n• Estimated yearly savings: ${v.savings ?? "—"}\n• Payback: about ${v.payback ?? "—"} years\n\nWe'll share the full PDF here. Reply with any questions.${SIGN}`,
  },
  {
    id: "quote_followup",
    label: "Follow up on quotation",
    context: "quotation",
    build: (v) =>
      `${hello(v)} Following up on quotation ${v.proposalNo ?? ""}. Would you like to go ahead, or should we adjust the system size or panels? We can also arrange a call with our engineer.${SIGN}`,
  },
  {
    id: "ticket_ack",
    label: "Complaint received",
    context: "ticket",
    build: (v) =>
      `${hello(v)} We've received your complaint ${v.ticketNo ?? ""}${v.issue ? ` (${v.issue})` : ""}. Our support team is on it and will update you shortly.${SIGN}`,
  },
  {
    id: "ticket_visit",
    label: "Engineer visit",
    context: "ticket",
    build: (v) =>
      `${hello(v)} Our engineer will visit for ticket ${v.ticketNo ?? ""}. Please make sure we can reach the inverter and the panels.${SIGN}`,
  },
  {
    id: "ticket_resolved",
    label: "Issue resolved",
    context: "ticket",
    build: (v) =>
      `${hello(v)} Your support ticket ${v.ticketNo ?? ""} has been resolved. Please let us know if everything is working well.${SIGN}`,
  },
];
