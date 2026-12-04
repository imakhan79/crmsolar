import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AuthShell } from "@/components/app/auth-shell";
import { LoginForm } from "./login-form";
import { DemoLogin } from "./demo-login";
import { demoLoginEnabled } from "@/lib/demo-accounts";

export const metadata: Metadata = { title: "Sign in" };

const NOTICES: Record<string, { tone: "ok" | "error"; text: string }> = {
  inactive: { tone: "error", text: "Your account is waiting for approval or has been deactivated. Contact your administrator." },
  confirmed: { tone: "ok", text: "Email confirmed. An administrator will approve your account and assign your branch, then you can sign in." },
  link: { tone: "error", text: "That confirmation link is invalid or has expired. If you already confirmed your email, just sign in; otherwise sign up again." },
};

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <AuthShell>
      <Suspense>
        <LoginContent searchParams={searchParams} />
      </Suspense>
    </AuthShell>
  );
}

async function LoginContent({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const sp = await searchParams;
  const next = typeof sp.next === "string" ? sp.next : "/dashboard";
  const key = typeof sp.error === "string" ? sp.error : typeof sp.notice === "string" ? sp.notice : "";
  const notice = NOTICES[key];
  return (
    <>
      <div>
        <h2 className="font-heading text-2xl font-bold tracking-tight">Sign in</h2>
        <p className="text-sm text-muted-foreground">Use your AE Power or AE Solar staff account.</p>
      </div>
      {notice && (
        <p
          role={notice.tone === "error" ? "alert" : "status"}
          className={
            notice.tone === "error"
              ? "rounded-md bg-destructive/10 p-3 text-sm text-destructive"
              : "rounded-md bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-400"
          }
        >
          {notice.text}
        </p>
      )}
      <LoginForm next={next} />
      <p className="text-center text-sm text-muted-foreground">
        New here?{" "}
        <Link href="/signup" className="font-medium text-primary underline-offset-4 hover:underline">
          Create an account
        </Link>
      </p>
      {demoLoginEnabled() && <DemoLogin />}
    </>
  );
}
