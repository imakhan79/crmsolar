"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Bell, BellOff, BellRing, Clock, Phone, X } from "lucide-react";
import { createClient, subscribeAsUser } from "@/lib/supabase/client";
import { setLiveDueCount } from "@/lib/due-count-store";
import { rescheduleFollowUp } from "@/lib/actions/followups";
import { KIND_ICON, kindLabel, pktLocal } from "@/components/app/follow-ups";
import { toastResult } from "@/components/app/toast-result";
import type { FollowUpKind } from "@/lib/types";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

type Reminder = {
  id: string;
  kind: FollowUpKind;
  due_at: string;
  note: string | null;
  lead: { id: string; customer_name: string; phone: string } | null;
};

const FOLLOW_UPS_HREF = "/dashboard/follow-ups";
const LOOKAHEAD_MS = 24 * 3_600_000; // reminders cover the next 24 hours
const FETCH_LIMIT = 200;
const PKT_OFFSET_MS = 5 * 3_600_000; // Pakistan has no daylight saving

/** End of the current day in Pakistan time, as epoch ms (same rule as the server-rendered badge). */
function endOfTodayPkt(now: number) {
  const d = new Date(now + PKT_OFFSET_MS);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1) - PKT_OFFSET_MS;
}
const TICK_MS = 20_000;
const RELOAD_MS = 5 * 60_000;
const SNOOZE_MS = 15 * 60_000;
const LEAD_KEY = "aep:reminder-lead-min";
const SENT_KEY = "aep:reminders-sent";
const SUMMARY_KEY = "aep:reminder-summary-at";
const SUMMARY_EVERY_MS = 3 * 3_600_000;
const LEAD_OPTIONS = [
  { value: "0", label: "At the due time" },
  { value: "10", label: "10 minutes before" },
  { value: "30", label: "30 minutes before" },
];

/** A reminder is identified by follow-up + due time, so rescheduling re-arms it. */
const reminderKey = (r: Reminder) => `${r.id}@${r.due_at}`;

function readSent(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(SENT_KEY) ?? "{}") as Record<string, number>;
  } catch {
    return {};
  }
}

/** Marks reminders as sent; returns the ones this tab should show (not already shown by another tab). */
function claim(keys: string[]): string[] {
  const sent = readSent();
  const now = Date.now();
  for (const k of Object.keys(sent)) if (now - sent[k] > 3 * 86_400_000) delete sent[k];
  const fresh = keys.filter((k) => !sent[k]);
  for (const k of fresh) sent[k] = now;
  localStorage.setItem(SENT_KEY, JSON.stringify(sent));
  return fresh;
}

/** Runs `fn` while holding a cross-tab lock where supported, so two open tabs don't both alert. */
function withLock(fn: () => void) {
  if (typeof navigator !== "undefined" && navigator.locks) navigator.locks.request("aep-reminders", async () => fn());
  else fn();
}

function relative(dueMs: number, now: number) {
  const mins = Math.round((dueMs - now) / 60_000);
  if (Math.abs(mins) < 1) return "due now";
  const span = (m: number) => (m < 60 ? `${m} min` : m < 1440 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} d`);
  return mins > 0 ? `in ${span(mins)}` : `${span(-mins)} overdue`;
}

/**
 * Header bell + reminders for the signed-in user's follow-ups: a pop-up (and, if allowed, a desktop
 * notification) when each follow-up is due, plus a one-off "you have N overdue" nudge per session.
 * Runs in the browser while the CRM is open in any tab.
 */
export function FollowUpReminders({ userId }: { userId: string }) {
  const router = useRouter();
  const [items, setItems] = useState<Reminder[]>([]);
  const [now, setNow] = useState(0);
  const [leadMin, setLeadMin] = useState("10");
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">("unsupported");
  const loaded = useRef(false);
  const startedAt = useRef(0);

  const load = useCallback(() => {
    createClient()
      .from("follow_ups")
      .select("id, kind, due_at, note, lead:leads(id, customer_name, phone)")
      .eq("assigned_to", userId)
      .is("done_at", null)
      .lt("due_at", new Date(Date.now() + LOOKAHEAD_MS).toISOString())
      .order("due_at")
      .limit(FETCH_LIMIT)
      .then(({ data, error }) => {
        if (error) return;
        if (!loaded.current) {
          // Browser-only preferences, read once the first fetch is back (after hydration).
          setLeadMin(localStorage.getItem(LEAD_KEY) ?? "10");
          setPermission(typeof Notification === "undefined" ? "unsupported" : Notification.permission);
        }
        setNow(Date.now());
        setItems(((data ?? []) as unknown as Reminder[]).filter((r) => r.lead));
        loaded.current = true;
      });
  }, [userId]);

  // Preferences, first load, periodic reload, realtime and tab-focus refresh.
  useEffect(() => {
    startedAt.current = Date.now();
    load();

    const supabase = createClient();
    let debounce: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = subscribeAsUser(supabase, () =>
      supabase.channel(`reminders-${userId}`).on("postgres_changes", { event: "*", schema: "public", table: "follow_ups" }, () => {
        clearTimeout(debounce);
        debounce = setTimeout(load, 500);
      })
    );
    const reload = setInterval(load, RELOAD_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        setNow(Date.now());
        load();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(debounce);
      clearInterval(reload);
      document.removeEventListener("visibilitychange", onVisible);
      unsubscribe();
    };
  }, [load, userId]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(t);
  }, []);

  const snooze = useCallback(async (r: Reminder) => {
    const res = await rescheduleFollowUp(r.id, pktLocal(Date.now() + SNOOZE_MS));
    toastResult(res.ok ? { ok: true, message: "Snoozed for 15 minutes" } : res);
  }, []);

  const notify = useCallback(
    (r: Reminder) => {
      const name = r.lead!.customer_name;
      const title = `${kindLabel(r.kind)} due: ${name}`;
      const body = [r.lead!.phone, r.note].filter(Boolean).join(" · ");
      const Icon = KIND_ICON[r.kind];

      toast.custom(
        (t) => (
          <div className="w-[356px] rounded-lg border border-l-4 border-l-primary bg-popover p-3 text-popover-foreground shadow-lg">
            <div className="flex items-start gap-2">
              <BellRing className="mt-0.5 size-4 shrink-0 text-primary" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-sm font-medium">
                  <Icon className="size-3.5 text-muted-foreground" />
                  <span className="truncate">{title}</span>
                </div>
                <div className="text-xs text-muted-foreground">
                  {relative(new Date(r.due_at).getTime(), Date.now())}
                  {body && ` · ${body}`}
                </div>
              </div>
              <button type="button" aria-label="Dismiss" className="text-muted-foreground hover:text-foreground" onClick={() => toast.dismiss(t)}>
                <X className="size-4" />
              </button>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5 pl-6">
              <a href={`tel:${r.lead!.phone}`} className={buttonVariants({ size: "xs" })} onClick={() => toast.dismiss(t)}>
                <Phone /> Call
              </a>
              <Button
                size="xs"
                variant="outline"
                onClick={() => {
                  toast.dismiss(t);
                  snooze(r);
                }}
              >
                <Clock /> Snooze 15 min
              </Button>
              <Button
                size="xs"
                variant="ghost"
                onClick={() => {
                  toast.dismiss(t);
                  router.push(FOLLOW_UPS_HREF);
                }}
              >
                Open follow-ups
              </Button>
            </div>
          </div>
        ),
        { id: reminderKey(r), duration: 5 * 60_000 }
      );

      if (typeof Notification !== "undefined" && Notification.permission === "granted" && document.visibilityState !== "visible") {
        const n = new Notification(title, { body, tag: reminderKey(r), icon: "/favicon.ico" });
        n.onclick = () => {
          window.focus();
          router.push(FOLLOW_UPS_HREF);
          n.close();
        };
      }
    },
    [router, snooze]
  );

  // Keep the sidebar's "overdue + due today" badge live. If the fetch hit its limit the count could
  // be short, so leave the server-rendered number in place instead.
  useEffect(() => {
    if (!loaded.current || !now) return;
    const end = endOfTodayPkt(now);
    setLiveDueCount(items.length >= FETCH_LIMIT ? null : items.filter((r) => new Date(r.due_at).getTime() < end).length);
  }, [items, now]);
  useEffect(() => () => setLiveDueCount(null), []);

  // Fire reminders whose time has come.
  useEffect(() => {
    if (!loaded.current || !now) return;
    const leadMs = Number(leadMin) * 60_000;
    const due = items.filter((r) => new Date(r.due_at).getTime() - leadMs <= now);
    if (!due.length) return;

    // Already overdue when the CRM was opened: one summary (at most every few hours), not a pop-up each.
    const stale = due.filter((r) => new Date(r.due_at).getTime() < startedAt.current);
    const live = due.filter((r) => new Date(r.due_at).getTime() >= startedAt.current);

    withLock(() => {
      claim(stale.map(reminderKey));
      const lastSummary = Number(localStorage.getItem(SUMMARY_KEY) ?? 0);
      if (stale.length && Date.now() - lastSummary > SUMMARY_EVERY_MS) {
        localStorage.setItem(SUMMARY_KEY, String(Date.now()));
        toast.warning(`You have ${stale.length} overdue follow-up${stale.length === 1 ? "" : "s"}`, {
          description: "Customers waiting on a call or message from you.",
          duration: 15_000,
          action: { label: "Open", onClick: () => router.push(FOLLOW_UPS_HREF) },
        });
      }
      const fresh = new Set(claim(live.map(reminderKey)));
      live.filter((r) => fresh.has(reminderKey(r))).slice(0, 5).forEach(notify);
    });
  }, [items, now, leadMin, notify, router]);

  function changeLead(v: string) {
    setLeadMin(v);
    localStorage.setItem(LEAD_KEY, v);
  }

  async function enableDesktop() {
    if (typeof Notification === "undefined") return;
    const p = await Notification.requestPermission();
    setPermission(p);
    if (p === "granted") toast.success("Desktop alerts on: you'll be alerted even when this tab is in the background");
    else toast.error("Desktop alerts are blocked. Allow notifications for this site in your browser settings.");
  }

  const overdue = now ? items.filter((r) => new Date(r.due_at).getTime() < now) : [];
  const upcoming = now ? items.filter((r) => new Date(r.due_at).getTime() >= now).slice(0, 5) : [];
  const shown = [...overdue.slice(0, 8), ...upcoming];

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            className="relative"
            aria-label={overdue.length ? `Follow-up reminders, ${overdue.length} overdue` : "Follow-up reminders"}
            title="Follow-up reminders"
          />
        }
      >
        {overdue.length ? <BellRing /> : <Bell />}
        {overdue.length > 0 && (
          <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground">
            {overdue.length > 99 ? "99+" : overdue.length}
          </span>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80">
        <DropdownMenuGroup>
          <DropdownMenuLabel>
            {overdue.length ? `${overdue.length} overdue` : "Nothing overdue"} · {items.length - overdue.length} in the next 24 h
          </DropdownMenuLabel>
          {shown.length === 0 && <div className="px-2 py-3 text-sm text-muted-foreground">You&apos;re all caught up.</div>}
          {shown.map((r) => {
            const Icon = KIND_ICON[r.kind];
            const dueMs = new Date(r.due_at).getTime();
            return (
              <DropdownMenuItem key={r.id} render={<Link href={FOLLOW_UPS_HREF} />} className="items-start">
                <Icon className="mt-0.5" />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{r.lead!.customer_name}</div>
                  <div className={cn("text-xs", dueMs < now ? "font-medium text-primary" : "text-muted-foreground")}>
                    {kindLabel(r.kind)} · {relative(dueMs, now)}
                  </div>
                </div>
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel>Remind me</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={leadMin} onValueChange={(v) => changeLead(String(v))}>
            {LEAD_OPTIONS.map((o) => (
              <DropdownMenuRadioItem key={o.value} value={o.value} closeOnClick={false}>
                {o.label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
        {permission !== "unsupported" && permission !== "granted" && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={enableDesktop}>
              {permission === "denied" ? <BellOff /> : <BellRing />}
              {permission === "denied" ? "Desktop alerts blocked in browser" : "Turn on desktop alerts"}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
