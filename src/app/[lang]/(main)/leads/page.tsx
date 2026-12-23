import { Metadata } from "next";
import { H1, Intro, Page, PageContent, Section } from "@/components/Layout";
import { LeadsDashboard } from "@/components/LeadsDashboard";
import { detectMacroAnomalies } from "@/lib/anomalies";
import { loadAllJurisdictions } from "@/lib/budgets/loader";
import { locales } from "@/lib/constants";
import { generateHreflangAlternates } from "@/lib/utils";

export const dynamic = "force-static";

export function generateStaticParams() {
  return locales.map((lang) => ({ lang }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string }>;
}): Promise<Metadata> {
  const { lang } = await params;
  return {
    title: "Spending Leads & Anomaly Radar | Canada Spends",
    description:
      "Deterministic spending anomalies, year-over-year ministry surges, debt-service ratios, and live federal contract leads backed by primary government sources.",
    alternates: generateHreflangAlternates(lang, "/leads"),
  };
}

export default async function LeadsPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  const initialLeads = detectMacroAnomalies();
  const auditLeads = detectMacroAnomalies({
    includeDataAudit: true,
    category: "data_reconciliation_drift",
  });
  const jurisdictionsAnalyzed = loadAllJurisdictions().length;
  const generatedAt = new Date().toISOString();

  return (
    <Page>
      <PageContent>
        <Section className="mt-4">
          <H1>Spending Leads &amp; Anomaly Radar</H1>
          <Intro>
            Deterministic fiscal outliers, year-over-year surges, and live
            federal contract leads backed by primary government sources.
          </Intro>
        </Section>
        <Section className="mt-6">
          <LeadsDashboard
            initialLeads={initialLeads}
            auditLeads={auditLeads}
            jurisdictionsAnalyzed={jurisdictionsAnalyzed}
            generatedAt={generatedAt}
            lang={lang}
          />
        </Section>
      </PageContent>
    </Page>
  );
}
