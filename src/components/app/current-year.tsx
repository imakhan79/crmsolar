"use client";

/** Renders the current year in the browser so the page itself can stay prerendered. */
export function CurrentYear() {
  return <span suppressHydrationWarning>{new Date().getFullYear()}</span>;
}
