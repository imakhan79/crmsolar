import Link from "next/link";
import { History } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";

/** Link to a record's audit history (render only for roles that can read the log). */
export function HistoryLink({ id }: { id: string }) {
  return (
    <Link href={`/dashboard/audit?row=${id}`} className={`${buttonVariants({ variant: "ghost" })} print:hidden`} title="Who changed what on this record">
      <History /> History
    </Link>
  );
}
