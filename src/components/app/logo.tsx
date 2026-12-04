import Image from "next/image";
import { cn } from "@/lib/utils";
import type { Brand } from "@/lib/types";
import powerDark from "@/assets/aepower-logo.png";
import powerLight from "@/assets/aepower-logo-light.png";
import solarDark from "@/assets/aesolar-logo.png";
import solarLight from "@/assets/aesolar-logo-light.png";

const LOGOS = {
  ae_power: { dark: powerDark, light: powerLight, alt: "AE Power — Powering Pakistan Since 2012" },
  ae_solar: { dark: solarDark, light: solarLight, alt: "AE Solar — Huawei Valuable Partner" },
} as const;

/**
 * Company logo. `invert` uses the white-text version for dark surfaces (sidebar,
 * login hero). Without `brand`, both companies' logos are shown side by side.
 * `tagline` adds the CRM label beneath.
 */
export function Logo({
  className,
  brand,
  invert,
  tagline,
  size = "md",
}: {
  className?: string;
  brand?: Brand;
  invert?: boolean;
  tagline?: boolean;
  size?: "sm" | "md" | "lg";
}) {
  const h = { sm: "h-10", md: "h-14", lg: "h-24" }[size];
  // AE Solar's wordmark is wide and short; scale it down so both marks look balanced.
  const solarH = { sm: "h-6", md: "h-8", lg: "h-14" }[size];
  const brands: Brand[] = brand ? [brand] : ["ae_power", "ae_solar"];
  return (
    <div className={cn("flex flex-col items-start gap-1.5", className)}>
      <div className="flex items-center gap-3">
        {brands.map((b) => (
          <Image
            key={b}
            src={invert ? LOGOS[b].light : LOGOS[b].dark}
            alt={LOGOS[b].alt}
            priority
            className={cn("w-auto", b === "ae_solar" && !brand ? solarH : h)}
          />
        ))}
      </div>
      {tagline && (
        <span
          className={cn(
            "font-heading text-[10px] font-semibold uppercase tracking-[0.2em]",
            invert ? "text-sidebar-foreground/60" : "text-muted-foreground"
          )}
        >
          Solar EPC · Huawei Trading CRM
        </span>
      )}
    </div>
  );
}
