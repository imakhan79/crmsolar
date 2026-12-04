"use client";

import { useTransition } from "react";
import { ShieldPlus } from "lucide-react";
import { extendWarranty } from "@/lib/actions/orders";
import { EXTENDED_WARRANTY_YEARS } from "@/lib/constants";
import { toastResult } from "@/components/app/toast-result";
import { Button } from "@/components/ui/button";

/** Extends a unit's warranty to the full extended term (e.g. Huawei 5 -> 10 years). */
export function ExtendWarrantyButton({ unitId }: { unitId: string }) {
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="ghost"
      size="xs"
      disabled={pending}
      onClick={() => startTransition(async () => toastResult(await extendWarranty(unitId)))}
      title={`Extend the warranty to ${EXTENDED_WARRANTY_YEARS} years from installation`}
    >
      <ShieldPlus /> Extend
    </Button>
  );
}
