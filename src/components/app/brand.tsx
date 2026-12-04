import { BRANDS, brandInfo } from "@/lib/constants";
import type { Brand } from "@/lib/types";
import { cn } from "@/lib/utils";
import { NativeSelect } from "@/components/app/native-select";

/** Brand colours from each logo: AE Power red, AE Solar green. */
export const BRAND_TONE: Record<Brand, string> = {
  ae_power: "bg-primary/10 text-primary",
  ae_solar: "bg-lime-100 text-green-800 dark:bg-green-950 dark:text-lime-300",
};

/** Small company tag shown on cards and table rows when both brands are listed together. */
export function BrandBadge({ brand, className }: { brand: Brand; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-5 shrink-0 items-center rounded-full px-2 text-[11px] font-semibold whitespace-nowrap",
        BRAND_TONE[brand],
        className
      )}
    >
      {brandInfo(brand).name}
    </span>
  );
}

/** Company picker for forms (`name="brand"`). */
export function BrandSelect({ id, defaultValue = "ae_power", disabled }: { id: string; defaultValue?: Brand; disabled?: boolean }) {
  return (
    <NativeSelect id={id} name="brand" defaultValue={defaultValue} disabled={disabled}>
      {BRANDS.map((b) => (
        <option key={b.id} value={b.id}>
          {b.name} · {b.business}
        </option>
      ))}
    </NativeSelect>
  );
}
