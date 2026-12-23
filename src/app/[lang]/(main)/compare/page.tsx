import { Metadata } from "next";
import { H1, Intro, Page, PageContent, Section } from "@/components/Layout";
import { CompareDashboard } from "@/components/CompareDashboard";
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
    title: "Compare Canadian Budgets | Canada Spends",
    description:
      "Compare provincial and municipal government spending, revenue, surplus/deficit, per-capita outlays, debt interest, and property tax burdens side by side.",
    alternates: generateHreflangAlternates(lang, "/compare"),
  };
}

export default async function ComparePage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  const jurisdictions = loadAllJurisdictions({ latestOnly: true }).map((j) => ({
    ...j,
    methodology: undefined,
    revenueStreams: [],
    departments: j.departments.slice(0, 5).map((d) => ({
      name: d.name,
      slug: d.slug,
      amountBillions: d.amountBillions,
      shareOfTotalPct: d.shareOfTotalPct,
    })),
  }));

  return (
    <Page>
      <PageContent>
        <Section className="mt-4">
          <H1>Compare Canadian Budgets</H1>
          <Intro>
            Side-by-side spending, revenue, per-capita outlays, and fiscal
            ratios across tracked provinces and municipalities.
          </Intro>
        </Section>
        <Section className="mt-6">
          <CompareDashboard jurisdictions={jurisdictions} lang={lang} />
        </Section>
      </PageContent>
    </Page>
  );
}
