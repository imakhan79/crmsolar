"use client";

import { toast } from "sonner";
import type { ActionResult } from "@/lib/types";

export function toastResult(res: ActionResult | null | undefined) {
  if (!res) return;
  if (res.ok) toast.success(res.message ?? "Saved");
  else toast.error(res.error);
}
