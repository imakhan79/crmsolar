import { cn } from "@/lib/utils";
import { Card } from "@/components/ui/card";

/** Pulsing placeholder block. */
export function Bone({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-md bg-muted", className)} />;
}

/** Placeholder for a page's data while it streams in behind Suspense. */
export function TableSkeleton({ rows = 8, label = "Loading…" }: { rows?: number; label?: string }) {
  return (
    <Card className="gap-0 overflow-hidden p-0" aria-busy="true" aria-label={label}>
      <div className="border-b bg-muted/40 px-4 py-3">
        <Bone className="h-4 w-2/3 max-w-lg" />
      </div>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-4 border-b px-4 py-3 last:border-0">
          <Bone className="h-4 w-28" />
          <Bone className="h-4 flex-1" />
          <Bone className="hidden h-4 w-24 sm:block" />
          <Bone className="hidden h-4 w-20 md:block" />
        </div>
      ))}
    </Card>
  );
}

/** Placeholder for card lists (follow-ups, surveys, tickets, projects). */
export function CardListSkeleton({ cards = 4, label = "Loading…" }: { cards?: number; label?: string }) {
  return (
    <div className="space-y-3" aria-busy="true" aria-label={label}>
      {Array.from({ length: cards }, (_, i) => (
        <Card key={i} className="gap-3 p-4">
          <Bone className="h-4 w-1/3" />
          <Bone className="h-3 w-2/3" />
          <Bone className="h-3 w-1/2" />
        </Card>
      ))}
    </div>
  );
}
