"use client";

import { useState } from "react";
import { Menu, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Logo } from "./logo";
import { SidebarNav } from "./sidebar-nav";

export function MobileNav({ isSuperAdmin, canPurchase = false, dueCount = 0 }: { isSuperAdmin: boolean; canPurchase?: boolean; dueCount?: number }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="lg:hidden">
      <Button variant="ghost" size="icon" aria-label="Open menu" onClick={() => setOpen(true)}>
        <Menu />
      </Button>
      {open && (
        <div className="fixed inset-0 z-50 flex">
          <div className="absolute inset-0 bg-black/40" onClick={() => setOpen(false)} />
          <aside className="relative flex w-72 flex-col gap-6 border-t-4 border-primary bg-sidebar p-4">
            <div className="flex items-center justify-between">
              <Logo invert tagline size="sm" />
              <Button variant="ghost" size="icon" aria-label="Close menu" className="text-sidebar-foreground" onClick={() => setOpen(false)}>
                <X />
              </Button>
            </div>
            <SidebarNav isSuperAdmin={isSuperAdmin} canPurchase={canPurchase} dueCount={dueCount} onNavigate={() => setOpen(false)} />
          </aside>
        </div>
      )}
    </div>
  );
}
