import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

/**
 * Landing point for the email confirmation link.
 * Handles both Supabase link styles: PKCE (?code=) from the default template and
 * ?token_hash=&type= from a customised template. New accounts are inactive until a
 * super admin approves them, so after confirming we sign out and explain that on /login.
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const code = params.get("code");
  const tokenHash = params.get("token_hash");
  const type = params.get("type") as EmailOtpType | null;
  const supabase = await createClient();

  let confirmed = false;
  if (code) confirmed = !(await supabase.auth.exchangeCodeForSession(code)).error;
  else if (tokenHash && type) confirmed = !(await supabase.auth.verifyOtp({ type, token_hash: tokenHash })).error;

  const dest = new URL("/login", request.nextUrl.origin);
  if (!confirmed) {
    dest.searchParams.set("error", "link");
    return NextResponse.redirect(dest);
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { data: profile } = user
    ? await supabase.from("profiles").select("is_active").eq("id", user.id).single()
    : { data: null };
  if (profile?.is_active) return NextResponse.redirect(new URL("/dashboard", request.nextUrl.origin));

  await supabase.auth.signOut();
  dest.searchParams.set("notice", "confirmed");
  return NextResponse.redirect(dest);
}
