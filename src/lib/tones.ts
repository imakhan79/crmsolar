/**
 * Status colours drawn from the AE Power logo (red, black, white), with amber kept
 * only for "needs attention". Use these instead of ad-hoc Tailwind colours so every
 * page speaks the same visual language.
 */
export const TONE = {
  /** Finished / approved / signed off: solid black, like the logo lettering. */
  done: "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900",
  /** In progress / awaiting the customer: soft brand red. */
  active: "bg-primary/10 text-primary",
  /** Not started, healthy, or informational. */
  neutral: "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200",
  /** Needs attention soon. */
  warn: "bg-amber-100 text-amber-800",
  /** Overdue, critical or expired: solid brand red. */
  danger: "bg-primary text-primary-foreground",
  /** Closed without success. */
  muted: "bg-zinc-100 text-zinc-500 line-through decoration-zinc-400 dark:bg-zinc-800",
} as const;
