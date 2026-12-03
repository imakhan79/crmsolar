import { createBrowserClient } from "@supabase/ssr";
import type { RealtimeChannel } from "@supabase/supabase-js";

export function createClient() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!
  );
}

type BrowserClient = ReturnType<typeof createClient>;

/**
 * Subscribes to a Realtime channel as the signed-in user.
 *
 * Realtime applies RLS to INSERT/UPDATE events using the token sent when the channel joins. If a
 * channel joins before the browser client has handed the session to Realtime, it joins as anon and
 * only DELETE events (which skip RLS) ever arrive. So pass the user's token explicitly first.
 * Returns a cleanup function that is safe to call before the subscription finishes.
 */
export function subscribeAsUser(supabase: BrowserClient, build: () => RealtimeChannel): () => void {
  let channel: RealtimeChannel | null = null;
  let cancelled = false;
  supabase.auth.getSession().then(async ({ data }) => {
    if (cancelled) return;
    if (data.session) await supabase.realtime.setAuth(data.session.access_token);
    if (cancelled) return;
    channel = build().subscribe();
  });
  return () => {
    cancelled = true;
    if (channel) supabase.removeChannel(channel);
  };
}
