"use client";

import { useState } from "react";
import { Building2, CalendarClock, Pencil } from "lucide-react";
import type { Lead } from "@/lib/types";
import { LeadActivityDialog, type Person } from "@/components/app/follow-ups";
import { WhatsAppButton } from "@/components/app/whatsapp-button";
import { Button } from "@/components/ui/button";
import { ConvertLeadDialog, EditLeadDialog } from "../lead-dialogs";

/** Header actions on a lead's page: WhatsApp, follow-ups, edit and convert to a trade account. */
export function LeadActions({
  lead,
  canEdit,
  canFollowUp,
  canConvert,
  staff,
  currentUserId,
  agentName,
}: {
  lead: Lead;
  canEdit: boolean;
  canFollowUp: boolean;
  canConvert: boolean;
  staff: Person[];
  currentUserId: string;
  agentName: string;
}) {
  const [dialog, setDialog] = useState<"edit" | "activity" | "convert" | null>(null);
  return (
    <>
      <WhatsAppButton
        phone={lead.phone}
        context="lead"
        leadId={canFollowUp ? lead.id : undefined}
        vars={{ name: lead.customer_name, agent: agentName, brand: lead.brand }}
      />
      <Button variant="outline" onClick={() => setDialog("activity")}>
        <CalendarClock /> Follow-ups
      </Button>
      {canConvert && (
        <Button variant="outline" onClick={() => setDialog("convert")} title="Make this lead a dealer or customer account">
          <Building2 /> Convert to account
        </Button>
      )}
      {canEdit && (
        <Button variant="outline" onClick={() => setDialog("edit")}>
          <Pencil /> Edit
        </Button>
      )}
      <EditLeadDialog lead={dialog === "edit" ? lead : null} onClose={() => setDialog(null)} />
      <ConvertLeadDialog lead={dialog === "convert" ? lead : null} onClose={() => setDialog(null)} />
      <LeadActivityDialog
        lead={dialog === "activity" ? lead : null}
        onClose={() => setDialog(null)}
        canEdit={canFollowUp}
        people={staff}
        currentUserId={currentUserId}
        agentName={agentName}
      />
    </>
  );
}
