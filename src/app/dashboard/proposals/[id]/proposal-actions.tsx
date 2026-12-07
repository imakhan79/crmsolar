"use client";

import { useTransition } from "react";
import Link from "next/link";
import { Check, FilePen, Printer, X } from "lucide-react";
import { updateProposalStatus } from "@/lib/actions/proposals";
import type { ProposalStatus } from "@/lib/types";
import { toastResult } from "@/components/app/toast-result";
import { Button, buttonVariants } from "@/components/ui/button";

export function ProposalActions({
  id,
  status,
  canEdit,
  superseded,
}: {
  id: string;
  status: ProposalStatus;
  canEdit: boolean;
  /** A revision replaced this quotation: it can no longer be accepted, rejected or revised. */
  superseded: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const set = (s: ProposalStatus) => startTransition(async () => toastResult(await updateProposalStatus(id, s)));

  return (
    <div className="flex flex-wrap gap-2">
      {canEdit && status !== "accepted" && !superseded && (
        <>
          <Link href={`/dashboard/proposals/new?revise=${id}`} className={buttonVariants({ variant: "outline" })}>
            <FilePen /> Revise
          </Link>
          <Button variant="outline" disabled={pending || status === "rejected"} onClick={() => set("rejected")}>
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
