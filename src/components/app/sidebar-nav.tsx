"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLiveDueCount } from "@/lib/due-count-store";
import {
  CalendarClock,
  ClipboardCheck,
  FileSpreadsheet,
  Gauge,
  Headset,
  KanbanSquare,
  Package,
  ShieldCheck,
  Users,
  Wrench,
} from "lucide-react";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/dashboard", label: "Dashboard", icon: Gauge },
  { href: "/dashboard/follow-ups", label: "Follow-ups", icon: CalendarClock },
  { href: "/dashboard/leads", label: "Leads & Pipeline", icon: KanbanSquare },
  { href: "/dashboard/surveys", label: "Site Surveys", icon: ClipboardCheck },
  { href: "/dashboard/proposals", label: "Proposals & BOQ", icon: FileSpreadsheet },
  { href: "/dashboard/projects", label: "Installation & Net Metering", icon: Wrench },
  { href: "/dashboard/warranty", label: "Warranty Vault", icon: ShieldCheck },
  { href: "/dashboard/support", label: "O&M Support Desk", icon: Headset },
];

export function SidebarNav({
  isSuperAdmin,
  dueCount = 0,
  onNavigate,
}: {
  isSuperAdmin: boolean;
  /** The user's follow-ups that are overdue or due today. */
  dueCount?: number;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const due = useLiveDueCount(dueCount);
  const items = isSuperAdmin
    ? [
        ...NAV,
        { href: "/dashboard/catalog", label: "Equipment Catalog", icon: Package },
        { href: "/dashboard/team", label: "Team & Roles", icon: Users },
      ]
    : NAV;
  return (
    <nav className="flex flex-col gap-0.5">
      {items.map(({ href, label, icon: Icon }) => {
        const active = href === "/dashboard" ? pathname === href : pathname.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex items-center gap-2.5 rounded-md px-3 py-2 text-sm transition-colors",
              active
                ? "bg-sidebar-primary font-semibold text-sidebar-primary-foreground shadow-sm shadow-black/30"
                : "text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
            )}
          >
            <Icon className="size-4" />
            {label}
            {href === "/dashboard/follow-ups" && due > 0 && (
              <span
                aria-label={`${due} due`}
                className={cn(
                  "ml-auto min-w-5 rounded-full px-1.5 text-center text-[11px] font-bold tabular-nums",
                  active ? "bg-white text-primary" : "bg-sidebar-primary text-sidebar-primary-foreground"
                )}
              >
                {due > 99 ? "99+" : due}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
