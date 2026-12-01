"use client";

import { useActionState } from "react";
import { signInDemo, type SignInState } from "@/lib/actions/auth";
import { DEMO_ACCOUNTS } from "@/lib/demo-accounts";
import { Button } from "@/components/ui/button";

export function DemoLogin() {
  const [state, action, pending] = useActionState<SignInState, FormData>(signInDemo, {});
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3 text-xs uppercase tracking-wide text-muted-foreground">
        <span className="h-px flex-1 bg-border" />
        One-click demo login
        <span className="h-px flex-1 bg-border" />
      </div>
      <form action={action} className="grid grid-cols-2 gap-2">
        {DEMO_ACCOUNTS.map((a) => (
          <Button
            key={a.email}
            type="submit"
            name="email"
            value={a.email}
            variant="outline"
            disabled={pending}
            className="h-auto flex-col items-start gap-0 px-3 py-2 text-left"
          >
            <span className="text-sm font-medium">{a.label}</span>
            <span className="text-xs font-normal text-muted-foreground">{a.detail}</span>
          </Button>
        ))}
      </form>
      {pending && <p className="text-center text-sm text-muted-foreground">Signing in…</p>}
      {state.error && <p className="text-sm text-destructive" role="alert">{state.error}</p>}
    </div>
  );
}
