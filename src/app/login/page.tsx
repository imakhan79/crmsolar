import type { Metadata } from "next";
import { Suspense } from "react";
import { Logo } from "@/components/app/logo";
import { LoginForm } from "./login-form";
import { DemoLogin } from "./demo-login";
import { demoLoginEnabled } from "@/lib/demo-accounts";
import { CurrentYear } from "@/components/app/current-year";

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <Suspense>
      <LoginContent searchParams={searchParams} />
    </Suspense>
  );
}

async function LoginContent({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const sp = await searchParams;
  const next = typeof sp.next === "string" ? sp.next : "/dashboard";
  const inactive = sp.error === "inactive";
  return (
    <main className="grid min-h-screen lg:grid-cols-2">
      <section className="relative hidden flex-col justify-between overflow-hidden bg-sidebar p-10 text-sidebar-foreground lg:flex">
        <div aria-hidden className="pointer-events-none absolute -right-32 -top-32 size-96 rounded-full bg-primary/25 blur-3xl" />
        <div aria-hidden className="pointer-events-none absolute -bottom-40 -left-24 size-80 rounded-full bg-primary/10 blur-3xl" />
        <div aria-hidden className="absolute inset-x-0 top-0 h-1 bg-primary" />
        <Logo invert tagline size="lg" className="relative" />
        <div className="relative space-y-5">
          <h1 className="font-heading text-4xl font-bold leading-tight tracking-tight">
            From first inquiry to <span className="text-sidebar-primary">green meter</span>, in one place.
          </h1>
          <p className="max-w-md text-sidebar-foreground/70">
            Leads, site surveys, BOQ proposals, installation, DISCO net metering, warranties and O&amp;M support
            across Lahore, Islamabad, Gujranwala and Karachi.
          </p>
        </div>
        <p className="relative text-xs text-sidebar-foreground/50">© <CurrentYear /> AE Power · Powering Pakistan Since 2012 · aepower.pk</p>
      </section>
      <section className="flex items-center justify-center p-6">
        <div className="w-full max-w-sm space-y-6">
          <div className="flex justify-center lg:hidden"><Logo size="lg" /></div>
          <div>
            <h2 className="font-heading text-2xl font-bold tracking-tight">Sign in</h2>
            <p className="text-sm text-muted-foreground">Use your AE Power staff account.</p>
          </div>
          {inactive && (
            <p className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
              Your account is inactive or has no profile. Contact your administrator.
            </p>
          )}
          <LoginForm next={next} />
          {demoLoginEnabled() && <DemoLogin />}
        </div>
      </section>
    </main>
  );
}
