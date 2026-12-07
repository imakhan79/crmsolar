import { Suspense } from "react";
import { Loader2, LogOut } from "lucide-react";
import { requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { nowMs } from "@/lib/format";
import { signOut } from "@/lib/actions/auth";
import { branchName, CAN, ROLE_LABELS } from "@/lib/constants";
import { Logo } from "@/components/app/logo";
import { SidebarNav } from "@/components/app/sidebar-nav";
import { MobileNav } from "@/components/app/mobile-nav";
import { FollowUpReminders } from "@/components/app/follow-up-reminders";
import { NotificationsMenu } from "@/components/app/notifications-menu";
import { Button } from "@/components/ui/button";

export default function DashboardLayout({ children }: LayoutProps<"/dashboard">) {
  return (
    <Suspense fallback={<ShellFallback />}>
      <DashboardShell>{children}</DashboardShell>
    </Suspense>
  );
}

function ShellFallback() {
  return (
    <div className="flex min-h-screen items-center justify-center text-sm text-muted-foreground">
      <Loader2 className="mr-2 size-4 animate-spin" /> Loading AE CRM…
    </div>
  );
}

function PageFallback() {
  return (
    <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
      <Loader2 className="size-4 animate-spin" /> Loading…
    </div>
  );
}

async function DashboardShell({ children }: { children: React.ReactNode }) {
  const profile = await requireProfile();
  const isSuperAdmin = profile.role === "super_admin";
  const canPurchase = CAN.purchasing.includes(profile.role);

  // Follow-ups badge: mine that are overdue or due before the end of today (Pakistan time, UTC+5).
  const pktNow = new Date(nowMs() + 5 * 3_600_000);
  const endOfTodayPkt = Date.UTC(pktNow.getUTCFullYear(), pktNow.getUTCMonth(), pktNow.getUTCDate() + 1) - 5 * 3_600_000;
  const supabase = await createClient();
  const { count: dueCount } = await supabase
    .from("follow_ups")
    .select("id", { count: "exact", head: true })
    .eq("assigned_to", profile.id)
    .is("done_at", null)
    .lt("due_at", new Date(endOfTodayPkt).toISOString());
  const initials = profile.full_name
    .split(" ")
    .filter((w) => /^[A-Za-z]/.test(w) && !w.endsWith("."))
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();

  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col gap-6 border-t-4 border-primary bg-sidebar p-4 lg:flex print:hidden">
        <Logo invert tagline className="px-2 pt-1" />
        <SidebarNav isSuperAdmin={isSuperAdmin} canPurchase={canPurchase} dueCount={dueCount ?? 0} />
        <div className="mt-auto rounded-lg border-l-2 border-sidebar-primary bg-sidebar-accent/60 p-3 text-xs text-sidebar-foreground/70">
          <div className="font-medium text-sidebar-foreground">{isSuperAdmin ? "All branches" : `${branchName(profile.branch_id)} branch`}</div>
          Signed in as {ROLE_LABELS[profile.role]}
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b bg-background/90 px-4 backdrop-blur print:hidden">
          <MobileNav isSuperAdmin={isSuperAdmin} canPurchase={canPurchase} dueCount={dueCount ?? 0} />
          <div className="ml-auto flex items-center gap-3">
            <NotificationsMenu userId={profile.id} />
            {CAN.followUps.includes(profile.role) && <FollowUpReminders userId={profile.id} />}
            <div className="hidden text-right sm:block">
              <div className="text-sm font-medium leading-tight">{profile.full_name}</div>
              <div className="text-xs text-muted-foreground">
                {ROLE_LABELS[profile.role]} · {isSuperAdmin ? "HQ" : branchName(profile.branch_id)}
              </div>
            </div>
            <div className="flex size-8 items-center justify-center rounded-full bg-zinc-900 font-heading text-xs font-bold text-primary ring-2 ring-primary/30">
              {initials || "AE"}
            </div>
            <form action={signOut}>
              <Button variant="ghost" size="icon" type="submit" aria-label="Sign out" title="Sign out">
                <LogOut />
              </Button>
            </form>
          </div>
        </header>
        <main className="flex-1 space-y-6 p-4 md:p-6 print:p-0">
          <Suspense fallback={<PageFallback />}>{children}</Suspense>
        </main>
      </div>
    </div>
  );
}
