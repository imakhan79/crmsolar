"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertTriangle, Boxes, CalendarCheck, CheckCheck, Clock, Headset, Inbox, KanbanSquare } from "lucide-react";
import { createClient, subscribeAsUser } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

type Kind = "ticket_assigned" | "lead_assigned" | "amc_visit_assigned" | "low_stock" | "sla_warning" | "sla_breached" | "amc_visit_overdue";
type Note = { id: string; kind: Kind; title: string; body: string | null; href: string | null; created_at: string; read_at: string | null };

const ICON: Record<Kind, React.ComponentType<{ className?: string }>> = {
  ticket_assigned: Headset,
  lead_assigned: KanbanSquare,
  amc_visit_assigned: CalendarCheck,
  low_stock: Boxes,
  sla_warning: Clock,
  sla_breached: AlertTriangle,
  amc_visit_overdue: CalendarCheck,
};
const URGENT: Kind[] = ["sla_breached", "sla_warning", "amc_visit_overdue", "low_stock"];

function ago(ts: string, now: number) {
  const m = Math.max(0, Math.round((now - new Date(ts).getTime()) / 60_000));
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return `${Math.round(h / 24)} d ago`;
}

/** In-app alerts for the signed-in person: live, with an unread count. */
export function NotificationsMenu({ userId }: { userId: string }) {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();
  const [items, setItems] = useState<Note[]>([]);
  const [now, setNow] = useState(0);

  const load = useCallback(async () => {
    const { data } = await supabase
      .from("notifications")
      .select("id, kind, title, body, href, created_at, read_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(30);
    setItems((data ?? []) as Note[]);
    setNow(Date.now());
  }, [supabase, userId]);

  useEffect(() => {
    // Initial load; later changes arrive live.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
    const unsubscribe = subscribeAsUser(supabase, () =>
      supabase
        .channel(`notifications-${userId}`)
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications", filter: `user_id=eq.${userId}` }, (payload) => {
          const n = payload.new as Note;
          setItems((list) => [n, ...list.filter((x) => x.id !== n.id)].slice(0, 30));
          setNow(Date.now());
          toast(n.title, { description: n.body ?? undefined, action: n.href ? { label: "Open", onClick: () => router.push(n.href!) } : undefined });
        })
    );
    const onVisible = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      unsubscribe();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [supabase, userId, load, router]);

  const unread = items.filter((n) => !n.read_at);

  async function open(n: Note) {
    if (!n.read_at) {
      setItems((list) => list.map((x) => (x.id === n.id ? { ...x, read_at: new Date().toISOString() } : x)));
      await supabase.from("notifications").update({ read_at: new Date().toISOString() }).eq("id", n.id);
    }
    if (n.href) router.push(n.href);
  }

  async function readAll() {
    const at = new Date().toISOString();
    setItems((list) => list.map((x) => (x.read_at ? x : { ...x, read_at: at })));
    await supabase.from("notifications").update({ read_at: at }).eq("user_id", userId).is("read_at", null);
  }

  return (
    <DropdownMenu onOpenChange={(o) => o && setNow(Date.now())}>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            className="relative"
            aria-label={unread.length ? `Notifications, ${unread.length} unread` : "Notifications"}
            title="Notifications"
          />
        }
      >
        <Inbox />
        {unread.length > 0 && (
          <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground">
            {unread.length > 99 ? "99+" : unread.length}
          </span>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-96">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="flex items-center justify-between">
            <span>{unread.length ? `${unread.length} unread` : "Notifications"}</span>
            {unread.length > 0 && (
              <button type="button" onClick={readAll} className="inline-flex items-center gap-1 text-xs font-normal text-primary hover:underline">
                <CheckCheck className="size-3.5" /> Mark all read
              </button>
            )}
          </DropdownMenuLabel>
          {items.length === 0 && <div className="px-2 py-3 text-sm text-muted-foreground">No notifications yet.</div>}
          {items.length > 0 && <DropdownMenuSeparator />}
          <div className="max-h-[60vh] overflow-y-auto">
            {items.map((n) => {
              const Icon = ICON[n.kind] ?? Inbox;
              return (
                <DropdownMenuItem key={n.id} onClick={() => open(n)} className={cn("items-start", !n.read_at && "bg-primary/5")}>
                  <Icon className={cn("mt-0.5", URGENT.includes(n.kind) && "text-primary")} />
                  <div className="min-w-0 flex-1">
                    <div className={cn("truncate", !n.read_at && "font-semibold")}>{n.title}</div>
                    {n.body && <div className="line-clamp-2 text-xs text-muted-foreground">{n.body}</div>}
                    <div className="text-[11px] text-muted-foreground">{now ? ago(n.created_at, now) : ""}</div>
                  </div>
                  {!n.read_at && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary" aria-label="Unread" />}
                </DropdownMenuItem>
              );
            })}
          </div>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
