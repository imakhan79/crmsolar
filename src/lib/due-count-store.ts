"use client";

import { useSyncExternalStore } from "react";

/**
 * Live count of the signed-in user's follow-ups that are overdue or due today (Pakistan time).
 * Published by <FollowUpReminders>, which already keeps those follow-ups in sync via Realtime;
 * read by the sidebar badge. `null` means "no live value yet": use the server-rendered count.
 */
let value: number | null = null;
const listeners = new Set<() => void>();

export function setLiveDueCount(next: number | null) {
  if (next === value) return;
  value = next;
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The live due count, falling back to `serverCount` until the first live value arrives. */
export function useLiveDueCount(serverCount: number) {
  const live = useSyncExternalStore(
    subscribe,
    () => value,
    () => null
  );
  return live ?? serverCount;
}
