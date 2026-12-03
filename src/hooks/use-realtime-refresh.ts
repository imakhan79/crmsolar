"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { createClient, subscribeAsUser } from "@/lib/supabase/client";

/**
 * Subscribes to Postgres changes on a table and refreshes server components.
 * RLS applies to Realtime, so users only receive events for rows they can see.
 */
export function useRealtimeRefresh(
  table: "leads" | "tickets" | "follow_ups",
  onEvent?: (payload: { eventType: string; new: Record<string, unknown>; old: Record<string, unknown> }) => void
) {
  const router = useRouter();
  const handler = useRef(onEvent);
  useEffect(() => {
    handler.current = onEvent;
  }, [onEvent]);

  useEffect(() => {
    const supabase = createClient();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = subscribeAsUser(supabase, () =>
      supabase.channel(`rt-${table}`).on("postgres_changes", { event: "*", schema: "public", table }, (payload) => {
        handler.current?.(payload as never);
        clearTimeout(timer);
        timer = setTimeout(() => router.refresh(), 400);
      })
    );
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
  }, [table, router]);
}
