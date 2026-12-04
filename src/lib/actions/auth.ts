"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { DEMO_ACCOUNTS, demoLoginEnabled } from "@/lib/demo-accounts";

export type SignInState = { error?: string };

export async function signIn(_prev: SignInState, formData: FormData): Promise<SignInState> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const next = String(formData.get("next") ?? "/dashboard");
  if (!email || !password) return { error: "Email and password are required." };

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error)
    return {
      error:
        error.code === "email_not_confirmed"
          ? "Confirm your email first: open the link we sent you, then sign in."
          : "Invalid email or password.",
    };

  // Self-registered accounts stay inactive until a super admin approves them.
  const { data: profile } = await supabase.from("profiles").select("is_active").eq("id", data.user.id).single();
  if (!profile?.is_active) {
    await supabase.auth.signOut();
    return { error: "Your account is waiting for approval. An administrator will activate it and assign your branch." };
  }

  redirect(next.startsWith("/dashboard") ? next : "/dashboard");
}

export type SignUpState = { error?: string; sentTo?: string; values?: { full_name: string; email: string } };

export async function signUp(_prev: SignUpState, formData: FormData): Promise<SignUpState> {
  const fullName = String(formData.get("full_name") ?? "").trim().slice(0, 100);
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");
  const values = { full_name: fullName, email };

  if (!fullName) return { error: "Enter your full name.", values };
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: "Enter a valid email address.", values };
  if (password.length < 8) return { error: "Password must be at least 8 characters.", values };
  if (password !== confirm) return { error: "Passwords do not match.", values };

  const h = await headers();
  const origin = h.get("origin") ?? `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`;

  const supabase = await createClient();
  const { error } = await supabase.auth.signUp({
    email,
    password,
    options: { emailRedirectTo: `${origin}/auth/confirm`, data: { full_name: fullName } },
  });
  if (error) {
    if (error.code === "weak_password") return { error: "Choose a stronger password.", values };
    if (error.code === "over_email_send_rate_limit" || error.status === 429)
      return { error: "Too many sign-ups right now. Please try again in a few minutes.", values };
    if (error.code === "signup_disabled") return { error: "Sign-up is currently closed. Ask an administrator for an account.", values };
    return { error: "Could not create the account. Please try again.", values };
  }
  // Supabase returns the same result for an existing email (no account enumeration), so do we.
  return { sentTo: email };
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}


export async function signInDemo(_prev: SignInState, formData: FormData): Promise<SignInState> {
  if (!demoLoginEnabled()) return { error: "Demo login is disabled." };
  const email = String(formData.get("email") ?? "");
  if (!DEMO_ACCOUNTS.some((a) => a.email === email)) return { error: "Unknown demo account." };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password: process.env.DEMO_PASSWORD! });
  if (error) return { error: "Demo account unavailable. Has 002_demo_users.sql been applied?" };

  redirect("/dashboard");
}
