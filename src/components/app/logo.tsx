import { cn } from "@/lib/utils";

export function Logo({ className, invert }: { className?: string; invert?: boolean }) {
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <svg viewBox="0 0 32 32" className="size-8 shrink-0" aria-hidden>
        <rect width="32" height="32" rx="8" className="fill-primary" />
        <circle cx="16" cy="13" r="5" fill="oklch(0.82 0.16 80)" />
        <path d="M7 24h18M9.5 20.5h13" stroke="white" strokeWidth="2" strokeLinecap="round" />
      </svg>
      <div className="leading-tight">
        <div className={cn("font-semibold tracking-tight", invert ? "text-sidebar-foreground" : "text-foreground")}>AE Power</div>
        <div className={cn("text-[11px]", invert ? "text-sidebar-foreground/60" : "text-muted-foreground")}>Solar EPC &amp; O&amp;M CRM</div>
      </div>
    </div>
  );
}
