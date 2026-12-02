import Image from "next/image";
import { cn } from "@/lib/utils";
import logoDark from "@/assets/aepower-logo.png";
import logoLight from "@/assets/aepower-logo-light.png";

/**
 * AE Power brand logo. `invert` uses the white-text version for dark surfaces
 * (sidebar, login hero). `tagline` adds the CRM label beneath.
 */
export function Logo({
  className,
  invert,
  tagline,
  size = "md",
}: {
  className?: string;
  invert?: boolean;
  tagline?: boolean;
  size?: "sm" | "md" | "lg";
}) {
  const h = { sm: "h-10", md: "h-14", lg: "h-24" }[size];
  return (
    <div className={cn("flex flex-col items-start gap-1.5", className)}>
      <Image src={invert ? logoLight : logoDark} alt="AE Power — Powering Pakistan Since 2012" priority className={cn("w-auto", h)} />
      {tagline && (
        <span
          className={cn(
            "font-heading text-[10px] font-semibold uppercase tracking-[0.2em]",
            invert ? "text-sidebar-foreground/60" : "text-muted-foreground"
          )}
        >
          Solar EPC &amp; O&amp;M CRM
        </span>
      )}
    </div>
  );
}
