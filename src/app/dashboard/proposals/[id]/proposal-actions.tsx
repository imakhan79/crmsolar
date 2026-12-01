"use client";

import { useTransition } from "react";
import { Check, Printer, X } from "lucide-react";
import { updateProposalStatus } from "@/lib/actions/proposals";
import type { ProposalStatus } from "@/lib/types";
import { toastResult } from "@/components/app/toast-result";
import { Button } from "@/components/ui/button";

export function ProposalActions({ id, status, canEdit }: { id: string; status: ProposalStatus; canEdit: boolean }) {
  const [pending, startTransition] = useTransition();
  const set = (s: ProposalStatus) => startTransition(async () => toastResult(await updateProposalStatus(id, s)));

  return (
    <div className="flex flex-wrap gap-2">
      {canEdit && status !== "accepted" && (
        <>
          <Button variant="outline" disabled={pending} onClick={() => set("rejected")}>
            <X /> Mark rejected
          </Button>
          <Button variant="outline" disabled={pending} onClick={() => set("accepted")}>
            <Check /> Accept & create project
          </Button>
        </>
      )}
      <Button onClick={() => window.print()}>
        <Printer /> Print / PDF
      </Button>
    </div>
  );
}
