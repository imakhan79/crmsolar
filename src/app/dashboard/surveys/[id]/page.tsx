import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { branchName, CAN } from "@/lib/constants";
import { formatDateTime, formatPKR } from "@/lib/format";
import { TONE } from "@/lib/tones";
import type { Brand, SiteSurvey } from "@/lib/types";
import { PageHeader } from "@/components/app/page-header";
import { Bone } from "@/components/app/skeletons";
import { BrandBadge } from "@/components/app/brand";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { SurveyEditor, type SurveyRow } from "../survey-list";

export const metadata: Metadata = { title: "Site Survey" };

export default function SurveyPage(props: PageProps<"/dashboard/surveys/[id]">) {
  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <Link href="/dashboard/surveys" className={buttonVariants({ variant: "ghost" })}>
        <ArrowLeft /> All surveys
      </Link>
      <Suspense fallback={<Bone className="h-96" />}>
        <SurveyContent {...props} />
      </Suspense>
    </div>
  );
}

async function SurveyContent({ params }: PageProps<"/dashboard/surveys/[id]">) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const profile = await requireProfile();
  const supabase = await createClient();

  const [{ data: s }, { data: staff }] = await Promise.all([
    supabase
      .from("site_surveys")
      .select("*, lead:leads(id, brand, customer_name, phone, address, disco, utility_ref, monthly_bill_pkr)")
      .eq("id", id)
      .maybeSingle(),
    supabase.from("profiles").select("id, full_name"),
  ]);
  if (!s) notFound();

  const survey = s as SiteSurvey & { lead: (NonNullable<SurveyRow["lead"]> & { id: string; brand: Brand }) | null };
  const names = new Map((staff ?? []).map((p) => [p.id as string, p.full_name as string]));
  // Private roof photos and SLD: signed links valid for an hour.
  const paths = [...(survey.roof_photo_paths ?? []), ...(survey.sld_path ? [survey.sld_path] : [])];
  const signed: Record<string, string> = {};
  if (paths.length) {
    const { data } = await supabase.storage.from("site-surveys").createSignedUrls(paths, 3600);
    for (const d of data ?? []) if (d.signedUrl && d.path) signed[d.path] = d.signedUrl;
  }
  const row: SurveyRow = {
    ...survey,
    lead: survey.lead,
    surveyorName: survey.surveyor_id ? names.get(survey.surveyor_id) ?? null : null,
    signedOffByName: survey.signed_off_by ? names.get(survey.signed_off_by) ?? null : null,
    photoUrls: (survey.roof_photo_paths ?? []).map((p) => ({ path: p, url: signed[p] ?? null })),
    sldUrl: survey.sld_path ? signed[survey.sld_path] ?? null : null,
  };
  const lead = survey.lead;

  return (
    <>
      <PageHeader
        title={lead?.customer_name ?? "Site survey"}
        description={`${branchName(survey.branch_id)} branch · ${row.surveyorName ?? "no surveyor"} · ${formatDateTime(survey.scheduled_at)}`}
      >
        {lead && <BrandBadge brand={lead.brand} />}
        {survey.status === "scheduled" && <Badge className={TONE.active}>Scheduled</Badge>}
        {survey.status === "completed" && <Badge className={TONE.neutral}>Completed</Badge>}
        {survey.status === "cancelled" && <Badge className={TONE.muted}>Cancelled</Badge>}
        {survey.engineering_signoff ? (
          <Badge className={TONE.done}><ShieldCheck className="size-3" /> Signed off</Badge>
        ) : (
          survey.status === "completed" && <Badge className={TONE.warn}>Awaiting sign-off</Badge>
        )}
      </PageHeader>

      {lead && (
        <p className="text-sm text-muted-foreground">
          <Link href={`/dashboard/leads/${lead.id}`} className="font-medium text-primary hover:underline">{lead.customer_name}</Link>
          {" · "}
          {lead.phone} · {lead.address ?? "no address"} · {lead.disco}
          {lead.utility_ref ? ` · ref ${lead.utility_ref}` : ""}
          {lead.monthly_bill_pkr ? ` · bill ${formatPKR(lead.monthly_bill_pkr)}/month` : ""}
        </p>
      )}

      <Card>
        <CardContent>
          <SurveyEditor row={row} canEdit={CAN.editSurveys.includes(profile.role)} canSignOff={CAN.signOffSurvey.includes(profile.role)} />
        </CardContent>
      </Card>
    </>
  );
}
