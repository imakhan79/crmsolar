"use client";

import { CONNECTION_TYPES, DISCOS } from "@/lib/constants";
import type { Brand, Disco, Lead } from "@/lib/types";
import { BrandSelect } from "@/components/app/brand";
import { NativeSelect } from "@/components/app/native-select";
import { Field } from "@/components/app/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

export const LEAD_SOURCES = ["Website", "Facebook Ads", "Instagram", "Google Ads", "Referral", "Walk-in", "Exhibition", "Phone"];

/** Customer fields shared by the New lead and Edit lead dialogs. */
export function LeadFormFields({
  lead,
  defaultDisco,
  defaultBrand = "ae_power",
  idPrefix = "lead",
}: {
  lead?: Lead;
  defaultDisco: Disco;
  defaultBrand?: Brand;
  idPrefix?: string;
}) {
  const id = (name: string) => `${idPrefix}-${name}`;
  const sources = lead?.source && !LEAD_SOURCES.includes(lead.source) ? [lead.source, ...LEAD_SOURCES] : LEAD_SOURCES;
  return (
    <>
      <Field label="Company *" htmlFor={id("brand")} className="sm:col-span-2">
        <BrandSelect id={id("brand")} defaultValue={lead?.brand ?? defaultBrand} />
      </Field>
      <Field label="Customer name *" htmlFor={id("customer_name")}>
        <Input id={id("customer_name")} name="customer_name" required defaultValue={lead?.customer_name} placeholder="e.g. Muhammad Ali" />
      </Field>
      <Field label="Phone *" htmlFor={id("phone")}>
        <Input id={id("phone")} name="phone" required defaultValue={lead?.phone} placeholder="+92 300 1234567" inputMode="tel" />
      </Field>
      <Field label="Email" htmlFor={id("email")}>
        <Input id={id("email")} name="email" type="email" defaultValue={lead?.email ?? ""} />
      </Field>
      <Field label="DISCO *" htmlFor={id("disco")}>
        <NativeSelect id={id("disco")} name="disco" key={lead ? lead.disco : defaultDisco} defaultValue={lead?.disco ?? defaultDisco}>
          {DISCOS.map((d) => (
            <option key={d} value={d}>{d}</option>
          ))}
        </NativeSelect>
      </Field>
      <Field label="Utility bill reference (14 digits)" htmlFor={id("utility_ref")}>
        <Input
          id={id("utility_ref")}
          name="utility_ref"
          inputMode="numeric"
          pattern="[0-9 ]{14,20}"
          maxLength={20}
          defaultValue={lead?.utility_ref ?? ""}
          placeholder="04 11234 5678901"
          title="Exactly 14 digits"
          className="font-mono"
        />
      </Field>
      <Field label="Monthly bill (PKR)" htmlFor={id("monthly_bill_pkr")}>
        <Input id={id("monthly_bill_pkr")} name="monthly_bill_pkr" type="number" min={0} step={100} defaultValue={lead?.monthly_bill_pkr ?? ""} placeholder="45000" />
      </Field>
      <Field label="Connection type" htmlFor={id("connection_type")}>
        <NativeSelect id={id("connection_type")} name="connection_type" defaultValue={lead?.connection_type ?? "residential"}>
          {CONNECTION_TYPES.map((c) => (
            <option key={c.value} value={c.value}>{c.label}</option>
          ))}
        </NativeSelect>
      </Field>
      <Field label="Sanctioned load (kW)" htmlFor={id("sanctioned_load_kw")}>
        <Input id={id("sanctioned_load_kw")} name="sanctioned_load_kw" type="number" min={0} step={0.5} defaultValue={lead?.sanctioned_load_kw ?? ""} />
      </Field>
      <Field label="Source" htmlFor={id("source")}>
        <NativeSelect id={id("source")} name="source" defaultValue={lead?.source ?? "Website"}>
          {sources.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </NativeSelect>
      </Field>
      <Field label="City" htmlFor={id("city")}>
        <Input id={id("city")} name="city" defaultValue={lead?.city ?? ""} />
      </Field>
      <Field label="Site address" htmlFor={id("address")} className="sm:col-span-2">
        <Input id={id("address")} name="address" defaultValue={lead?.address ?? ""} placeholder="House, street, area, city" />
      </Field>
      <Field label="Products of interest (AE Solar trade)" htmlFor={id("products_interest")} className="sm:col-span-2">
        <Input
          id={id("products_interest")}
          name="products_interest"
          maxLength={500}
          defaultValue={lead?.products_interest ?? ""}
          placeholder="e.g. 10 × SUN2000-10KTL, 2 × LUNA2000 battery"
        />
      </Field>
      <Field label="Notes" htmlFor={id("notes")} className="sm:col-span-2">
        <Textarea id={id("notes")} name="notes" rows={2} defaultValue={lead?.notes ?? ""} />
      </Field>
    </>
  );
}
