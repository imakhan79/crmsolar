"use client";

import { Fragment } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLiveDueCount } from "@/lib/due-count-store";
import {
  BarChart3,
  Boxes,
  Building2,
  CalendarCheck,
  History,
  CalendarClock,
  ClipboardCheck,
  FileSpreadsheet,
  Gauge,
  Headset,
  KanbanSquare,
  Package,
  ReceiptText,
  ShieldCheck,
  ShoppingCart,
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
  { href: "/dashboard/amc", label: "AMC Contracts", icon: CalendarCheck },
  // AE Solar trading
  { href: "/dashboard/accounts", label: "Dealer Accounts", icon: Building2, section: "AE Solar trading" },
  { href: "/dashboard/orders", label: "Sales Orders", icon: ReceiptText },
  { href: "/dashboard/stock", label: "Stock", icon: Boxes },
];

/** Managers and super admins (mirrors CAN.reports). */
const REPORTS = { href: "/dashboard/reports", label: "Reports", icon: BarChart3 };

/** Managers and super admins (mirrors CAN.audit). */
const AUDIT = { href: "/dashboard/audit", label: "Audit log", icon: History };

/** Supplier costs stay with managers (mirrors CAN.purchasing). */
const PURCHASING = { href: "/dashboard/purchasing", label: "Purchasing", icon: ShoppingCart };

export function SidebarNav({
  isSuperAdmin,
  canPurchase = false,
  dueCount = 0,
  onNavigate,
}: {
  isSuperAdmin: boolean;
  /** Branch managers and super admins see Reports and Purchasing. */
  canPurchase?: boolean;
  /** The user's follow-ups that are overdue or due today. */
  dueCount?: number;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const due = useLiveDueCount(dueCount);
  // Managers (canPurchase) also get Reports, right after the dashboard.
  const base = canPurchase ? [NAV[0], REPORTS, ...NAV.slice(1)] : NAV;
  const trade = canPurchase ? [...base, PURCHASING, AUDIT] : base;
  const items = isSuperAdmin
    ? [
        ...trade,
        { href: "/dashboard/catalog", label: "Equipment Catalog", icon: Package, section: "Admin" },
        { href: "/dashboard/team", label: "Team & Roles", icon: Users },
      ]
    : trade;
  return (
    <nav className="flex flex-col gap-0.5">
      {items.map(({ href, label, icon: Icon, section }: (typeof NAV)[number] & { section?: string }) => {
        const active = href === "/dashboard" ? pathname === href : pathname.startsWith(href);
        return (
          <Fragment key={href}>
            {section && (
              <div className="mt-3 px-3 pb-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-sidebar-foreground/45">
                {section}
              </div>
            )}
            <Link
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
          </Fragment>
        );
      })}
    </nav>
  );
}
