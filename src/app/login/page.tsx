import type { Metadata } from "next";
import { Suspense } from "react";
import { Logo } from "@/components/app/logo";
import { LoginForm } from "./login-form";
import { DemoLogin } from "./demo-login";
import { demoLoginEnabled } from "@/lib/demo-accounts";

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
      <section className="hidden flex-col justify-between bg-sidebar p-10 text-sidebar-foreground lg:flex">
        <Logo invert />
        <div className="space-y-4">
          <h1 className="text-3xl font-semibold leading-tight">
            From first inquiry to green meter, in one place.
          </h1>
          <p className="max-w-md text-sidebar-foreground/70">
            Leads, site surveys, BOQ proposals, installation, DISCO net metering, warranties and O&amp;M support
            across Lahore, Islamabad, Gujranwala and Karachi.
          </p>
        </div>
        <p className="text-xs text-sidebar-foreground/50">© {new Date().getFullYear()} AE Power · aepower.pk</p>
      </section>
      <section className="flex items-center justify-center p-6">
        <div className="w-full max-w-sm space-y-6">
          <div className="lg:hidden"><Logo /></div>
          <div>
            <h2 className="text-2xl font-semibold">Sign in</h2>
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
