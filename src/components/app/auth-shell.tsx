import { Suspense } from "react";
import { Logo } from "@/components/app/logo";
import { CurrentYear } from "@/components/app/current-year";

/** Two-column layout shared by sign-in and sign-up: brand panel on the left, form on the right. */
export function AuthShell({ children }: { children: React.ReactNode }) {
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
            AE Power installations and AE Solar Huawei sales: leads, site surveys, quotations, installation, DISCO
            net metering, warranties and O&amp;M support across Lahore, Islamabad, Gujranwala and Karachi.
          </p>
        </div>
        <p className="relative text-xs text-sidebar-foreground/50">© <Suspense><CurrentYear /></Suspense> AE Power · aepower.pk · AE Solar · aesolar.pk</p>
      </section>
      <section className="flex items-center justify-center p-6">
        <div className="w-full max-w-sm space-y-6">
          <div className="flex justify-center lg:hidden"><Logo size="lg" /></div>
          {children}
        </div>
      </section>
    </main>
  );
}
