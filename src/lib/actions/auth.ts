"use server";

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
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) return { error: "Invalid email or password." };

  redirect(next.startsWith("/dashboard") ? next : "/dashboard");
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
