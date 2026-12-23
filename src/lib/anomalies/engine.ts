import {
  loadAllJurisdictions,
  validateAllJurisdictions,
} from "@/lib/budgets/loader";
import {
  NormalizedCategory,
  NormalizedJurisdiction,
  ValidationReport,
  formatBillions,
  slugify,
} from "@/lib/budgets/schema";
import {
  AnomalyCitation,
  AnomalySeverity,
  MacroAnomalyOptions,
  SpendingAnomaly,
} from "./types";

const SEVERITY_RANK: Record<AnomalySeverity, number> = {
  high: 3,
  medium: 2,
  low: 1,
};

const RESIDUAL_DEPARTMENT_PATTERNS = [
  /^other programs?$/i,
  /^other appropriations?$/i,
  /^unreported$/i,
  /^unallocated$/i,
  /^consolidation/i,
  /^change in inventory/i,
  /^general adjustments?$/i,
];

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round(value: number, decimals = 2): number {
  return Number(value.toFixed(decimals));
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

function formatCad(value: number): string {
  const abs = Math.abs(Math.round(value));
  return `${value < 0 ? "-" : ""}$${abs.toLocaleString("en-CA")}`;
}

function formatSignedPct(value: number, decimals = 1): string {
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(decimals)}%`;
}

function formatSignedBillions(value: number): string {
  const sign = value > 0 ? "+" : "";
  return `${sign}${formatBillions(value)}`;
}

function buildCitations(
  ...jurisdictions: NormalizedJurisdiction[]
): AnomalyCitation[] {
  const seen = new Set<string>();
  const citations: AnomalyCitation[] = [];

  for (const j of jurisdictions) {
    const refs =
      j.sources.length > 0
        ? j.sources
        : j.sourceUrl
          ? [
              {
                label: `${j.name} Financial Report (${j.financialYear})`,
                url: j.sourceUrl,
              },
            ]
          : [];
    for (const ref of refs) {
      if (!ref.url || seen.has(ref.url)) continue;
      seen.add(ref.url);
      citations.push({
        label: ref.label || `${j.name} (${j.financialYear})`,
        url: ref.url,
      });
    }
  }

  return citations;
}

function normalizeDepartmentMatchKey(dept: NormalizedCategory): string {
  const cleaned = dept.name
    .replace(/^(ministry|department|office)\s+of\s+(the\s+)?/i, "")
    .replace(/\s*→\s*.+$/, "")
    .trim();
  return slugify(cleaned || dept.name);
}

function isResidualDepartment(name: string): boolean {
  const trimmed = name.trim();
  return RESIDUAL_DEPARTMENT_PATTERNS.some((pattern) => pattern.test(trimmed));
}

function getLatestByJurisdiction(
  jurisdictions: NormalizedJurisdiction[],
): NormalizedJurisdiction[] {
  const latest = new Map<string, NormalizedJurisdiction>();
  for (const j of jurisdictions) {
    const key = `${j.level}:${j.province}:${j.slug}`;
    const existing = latest.get(key);
    if (!existing || Number(j.year) > Number(existing.year)) {
      latest.set(key, j);
    }
  }
  return [...latest.values()];
}

function groupSeriesByJurisdiction(
  jurisdictions: NormalizedJurisdiction[],
): Map<string, NormalizedJurisdiction[]> {
  const groups = new Map<string, NormalizedJurisdiction[]>();
  for (const j of jurisdictions) {
    const key = `${j.level}:${j.province}:${j.slug}`;
    const list = groups.get(key) ?? [];
    list.push(j);
    groups.set(key, list);
  }
  for (const list of groups.values()) {
    list.sort((a, b) => Number(a.year) - Number(b.year));
  }
  return groups;
}

function detectYoYTotalSpendingJumps(
  seriesMap: Map<string, NormalizedJurisdiction[]>,
): SpendingAnomaly[] {
  const anomalies: SpendingAnomaly[] = [];

  for (const series of seriesMap.values()) {
    if (series.length < 2) continue;

    for (let i = 1; i < series.length; i++) {
      const prev = series[i - 1];
      const curr = series[i];
      if (Number(curr.year) - Number(prev.year) !== 1) continue;
      if (prev.spendingBillions <= 0 || curr.spendingBillions <= 0) continue;

      const diffBillions = curr.spendingBillions - prev.spendingBillions;
      const deltaPct = (diffBillions / prev.spendingBillions) * 100;

      if (deltaPct < 8 && deltaPct > -5) continue;

      const direction = deltaPct >= 0 ? "rose" : "fell";
      const severity: AnomalySeverity =
        deltaPct >= 12 ||
        deltaPct <= -10 ||
        (deltaPct >= 8 && Math.abs(diffBillions) >= 10)
          ? "high"
          : "medium";

      const score = round(
        clamp(
          62 +
            Math.min(24, Math.abs(deltaPct) * 1.4) +
            Math.min(
              12,
              Math.log10(Math.max(1, Math.abs(diffBillions) * 1000)) * 2.8,
            ),
          0,
          98,
        ),
        1,
      );

      // Find top positive/negative department drivers for the content angle
      const prevDepts = new Map(
        prev.departments.map((d) => [normalizeDepartmentMatchKey(d), d]),
      );
      const drivers = curr.departments
        .filter((d) => d.amountBillions > 0 && !isResidualDepartment(d.name))
        .map((d) => {
          const prevDept = prevDepts.get(normalizeDepartmentMatchKey(d));
          if (!prevDept || prevDept.amountBillions <= 0) return null;
          return {
            name: d.name,
            diff: d.amountBillions - prevDept.amountBillions,
          };
        })
        .filter((x): x is { name: string; diff: number } => x !== null)
        .sort((a, b) => (deltaPct >= 0 ? b.diff - a.diff : a.diff - b.diff))
        .slice(0, 3);

      const driverPhrase =
        drivers.length > 0
          ? ` Largest line-item drivers: ${drivers
              .map((d) => `${d.name} (${formatSignedBillions(d.diff)})`)
              .join(", ")}.`
          : "";

      const revDiffPct =
        prev.revenueBillions > 0
          ? ((curr.revenueBillions - prev.revenueBillions) /
              prev.revenueBillions) *
            100
          : null;
      const revContext =
        revDiffPct !== null
          ? ` Revenue moved ${formatSignedPct(revDiffPct)} over the same period (to ${formatBillions(curr.revenueBillions)}).`
          : "";

      anomalies.push({
        id: `yoy_total_spending_jump:${curr.id}`,
        category: "yoy_total_spending_jump",
        severity,
        score,
        level: curr.level,
        jurisdictionId: curr.id,
        jurisdictionName: curr.name,
        financialYear: curr.financialYear,
        headline: `${curr.name} total spending ${direction} ${Math.abs(deltaPct).toFixed(1)}% YoY to ${formatBillions(curr.spendingBillions)} in FY ${curr.financialYear}`,
        summary: `${curr.name} consolidated spending moved ${formatSignedBillions(diffBillions)} (${formatSignedPct(deltaPct)}) from ${formatBillions(prev.spendingBillions)} in FY ${prev.financialYear} to ${formatBillions(curr.spendingBillions)} in FY ${curr.financialYear}.${revContext}`,
        metricValue: round(curr.spendingBillions, 3),
        metricFormatted: formatBillions(curr.spendingBillions),
        baselineValue: round(prev.spendingBillions, 3),
        baselineFormatted: `${formatBillions(prev.spendingBillions)} (FY ${prev.financialYear})`,
        deltaPct: round(deltaPct, 1),
        contentAngle: `Track how ${curr.name}'s ${formatSignedPct(deltaPct)} nominal spending shift compares against inflation and population growth.${driverPhrase}`,
        caveat:
          "Consolidated Public Accounts figures use accrual accounting and include one-time legal settlements, retroactive collective bargaining payments, and capital amortization. Compare against real per-capita spending before attributing changes to ongoing program expansion.",
        citations: buildCitations(curr, prev),
        webPath: curr.webPath,
      });
    }
  }

  return anomalies;
}

function detectYoYDepartmentSurges(
  seriesMap: Map<string, NormalizedJurisdiction[]>,
): SpendingAnomaly[] {
  const anomalies: SpendingAnomaly[] = [];

  for (const series of seriesMap.values()) {
    if (series.length < 2) continue;

    for (let i = 1; i < series.length; i++) {
      const prev = series[i - 1];
      const curr = series[i];
      if (Number(curr.year) - Number(prev.year) !== 1) continue;

      const prevBySlug = new Map<string, NormalizedCategory>();
      const prevByNormalized = new Map<string, NormalizedCategory>();
      for (const d of prev.departments) {
        if (d.amountBillions <= 0 || isResidualDepartment(d.name)) continue;
        prevBySlug.set(d.slug, d);
        const norm = normalizeDepartmentMatchKey(d);
        if (!prevByNormalized.has(norm)) {
          prevByNormalized.set(norm, d);
        }
      }

      const matchedPrevSlugs = new Set<string>();

      for (const currDept of curr.departments) {
        if (
          currDept.amountBillions <= 0 ||
          isResidualDepartment(currDept.name)
        ) {
          continue;
        }
        const prevDept =
          prevBySlug.get(currDept.slug) ??
          prevByNormalized.get(normalizeDepartmentMatchKey(currDept));

        if (!prevDept || matchedPrevSlugs.has(prevDept.slug)) continue;
        // Require >= $100M ($0.1B) base to filter small-denominator noise
        if (prevDept.amountBillions < 0.1) continue;

        matchedPrevSlugs.add(prevDept.slug);

        const diffBillions = currDept.amountBillions - prevDept.amountBillions;
        const deltaPct = (diffBillions / prevDept.amountBillions) * 100;
        if (Math.abs(deltaPct) < 15) continue;

        const isSurge = deltaPct > 0;
        const absDelta = Math.abs(deltaPct);
        const absDiff = Math.abs(diffBillions);

        const severity: AnomalySeverity =
          (absDelta >= 30 && absDiff >= 0.5) ||
          (absDiff >= 2.0 && absDelta >= 20) ||
          absDelta >= 100
            ? "high"
            : absDelta >= 20 || absDiff >= 0.5
              ? "medium"
              : "low";

        const score = round(
          clamp(
            44 +
              Math.min(26, Math.log1p(absDelta) * 5.2) +
              Math.min(26, Math.log10(Math.max(10, absDiff * 1000)) * 6.5),
            0,
            96,
          ),
          1,
        );

        const extremeReorgNote =
          absDelta >= 75
            ? " A year-over-year swing of this magnitude frequently reflects machinery-of-government transfers between ministries or one-time legal/treaty settlements; verify the ministry annual report notes before treating it as organic spending growth."
            : " Ministry totals can shift due to machinery-of-government reorganizations, capital timing, crop/disaster payouts, or accrual adjustments between fiscal years.";

        anomalies.push({
          id: `yoy_department_surge:${curr.id}:${currDept.slug}`,
          category: "yoy_department_surge",
          severity,
          score,
          level: curr.level,
          jurisdictionId: curr.id,
          jurisdictionName: curr.name,
          financialYear: curr.financialYear,
          headline: `${curr.name} ${currDept.name} spending ${isSurge ? "surged" : "dropped"} ${absDelta.toFixed(1)}% YoY to ${formatBillions(currDept.amountBillions)}`,
          summary: `In FY ${curr.financialYear}, ${curr.name}'s ${currDept.name} moved ${formatSignedBillions(diffBillions)} (${formatSignedPct(deltaPct)}) from ${formatBillions(prevDept.amountBillions)} in FY ${prev.financialYear} to ${formatBillions(currDept.amountBillions)}, now representing ${currDept.shareOfTotalPct.toFixed(1)}% of total spending.`,
          metricValue: round(currDept.amountBillions, 4),
          metricFormatted: formatBillions(currDept.amountBillions),
          baselineValue: round(prevDept.amountBillions, 4),
          baselineFormatted: `${formatBillions(prevDept.amountBillions)} (FY ${prev.financialYear})`,
          deltaPct: round(deltaPct, 1),
          contentAngle: `Examine which sub-programs inside ${curr.name}'s ${currDept.name} accounted for the ${formatSignedBillions(diffBillions)} swing in FY ${curr.financialYear} and whether the change is recurring or one-time.`,
          caveat: `Figures are drawn from ${curr.name} Public Accounts ministry schedules.${extremeReorgNote}`,
          citations: buildCitations(curr, prev),
          webPath: curr.webPath,
        });
      }
    }
  }

  return anomalies;
}

function detectPerCapitaPeerOutliers(
  latestJurisdictions: NormalizedJurisdiction[],
): SpendingAnomaly[] {
  const anomalies: SpendingAnomaly[] = [];
  const peerGroups: Array<{
    level: "provincial" | "municipal";
    plural: string;
  }> = [
    { level: "provincial", plural: "provinces" },
    { level: "municipal", plural: "municipalities" },
  ];

  for (const group of peerGroups) {
    const peers = latestJurisdictions.filter(
      (j) =>
        j.level === group.level &&
        j.perCapitaSpendingCad !== null &&
        j.perCapitaSpendingCad > 0,
    );
    if (peers.length < 2) continue;

    const peerMedian = median(peers.map((p) => p.perCapitaSpendingCad!));
    if (peerMedian <= 0) continue;

    for (const j of peers) {
      const value = j.perCapitaSpendingCad!;
      const deltaPct = ((value - peerMedian) / peerMedian) * 100;
      if (Math.abs(deltaPct) < 15) continue;

      const above = deltaPct > 0;
      const absDelta = Math.abs(deltaPct);
      const severity: AnomalySeverity =
        absDelta >= 30 ? "high" : absDelta >= 20 ? "medium" : "low";

      const score = round(clamp(50 + Math.min(35, absDelta * 0.9), 0, 90), 1);
      const diffCad = value - peerMedian;

      const caveat =
        group.level === "municipal"
          ? "Municipal service mandates vary widely across provinces: Toronto directly funds transit (TTC), social housing, and social/family services on the city balance sheet, while in Vancouver and Edmonton several of those functions are funded provincially or by regional authorities (such as TransLink). Consolidated statements may also include provincial/regional tax requisitions and accrual capital items."
          : "Provincial per-capita spending varies with age demographics, northern and remote service delivery costs, natural-resource revenue cycles, and fiscal year coverage. Population figures use summary.json where provided or Statistics Canada 2024 estimates.";

      anomalies.push({
        id: `per_capita_peer_outlier:${j.id}`,
        category: "per_capita_peer_outlier",
        severity,
        score,
        level: j.level,
        jurisdictionId: j.id,
        jurisdictionName: j.name,
        financialYear: j.financialYear,
        headline: `${j.name} spends ${formatCad(value)} per capita — ${absDelta.toFixed(1)}% ${above ? "above" : "below"} tracked ${group.level} median`,
        summary: `${j.name} spent ${formatCad(value)} per resident in FY ${j.financialYear} (${formatBillions(j.spendingBillions)} across ${j.population!.toLocaleString("en-CA")} residents), which is ${formatCad(diffCad)} (${formatSignedPct(deltaPct)}) relative to the ${formatCad(peerMedian)} median across ${peers.length} tracked ${group.plural}.`,
        metricValue: value,
        metricFormatted: `${formatCad(value)}/capita`,
        baselineValue: Math.round(peerMedian),
        baselineFormatted: `${formatCad(peerMedian)}/capita (${peers.length}-${group.level === "provincial" ? "province" : "city"} median)`,
        deltaPct: round(deltaPct, 1),
        contentAngle: `Compare ${j.name}'s top spending categories per resident against peer ${group.plural} to separate structural mandate differences from unit-cost or program-scale differences.`,
        caveat,
        citations: buildCitations(j),
        webPath: j.webPath,
      });
    }
  }

  return anomalies;
}

function detectDebtServiceBurden(
  latestJurisdictions: NormalizedJurisdiction[],
): SpendingAnomaly[] {
  const candidates = latestJurisdictions
    .filter(
      (j) =>
        (j.level === "federal" || j.level === "provincial") &&
        j.debtInterestBillions !== null &&
        j.debtInterestShareOfRevenuePct !== null &&
        j.debtInterestShareOfRevenuePct >= 5,
    )
    .sort(
      (a, b) =>
        (b.debtInterestShareOfRevenuePct ?? 0) -
        (a.debtInterestShareOfRevenuePct ?? 0),
    );

  return candidates.map((j, index) => {
    const sharePct = j.debtInterestShareOfRevenuePct!;
    const debtInt = j.debtInterestBillions!;
    const perCapitaInterest =
      j.population && j.population > 0
        ? Math.round((debtInt * 1_000_000_000) / j.population)
        : null;

    const severity: AnomalySeverity =
      sharePct >= 9 ? "high" : sharePct >= 6.5 ? "medium" : "low";
    const score = round(clamp(55 + Math.min(38, sharePct * 3.5), 0, 95), 1);

    // Dynamically find a well-known major department that debt interest exceeds (zero hallucination)
    const smallerMajorDept = j.departments.find(
      (d) =>
        d.amountBillions > 0 &&
        d.amountBillions < debtInt &&
        !d.name.toLowerCase().includes("debt") &&
        !d.name.toLowerCase().includes("interest") &&
        !isResidualDepartment(d.name) &&
        d.amountBillions >= debtInt * 0.4,
    );

    const comparisonNote = smallerMajorDept
      ? ` Debt servicing exceeds ${smallerMajorDept.name} (${formatBillions(smallerMajorDept.amountBillions)}).`
      : "";
    const perCapitaNote =
      perCapitaInterest !== null
        ? ` — ${formatCad(perCapitaInterest)} per resident —`
        : "";

    return {
      id: `debt_service_burden:${j.id}`,
      category: "debt_service_burden",
      severity,
      score,
      level: j.level,
      jurisdictionId: j.id,
      jurisdictionName: j.name,
      financialYear: j.financialYear,
      headline: `Debt interest consumes ${sharePct.toFixed(1)}% of ${j.name} revenue (${formatBillions(debtInt)} in FY ${j.financialYear})`,
      summary: `Ranked #${index + 1} among tracked federal and provincial budgets, ${j.name} spent ${formatBillions(debtInt)} on public debt interest in FY ${j.financialYear}, absorbing ${sharePct.toFixed(1)}% of ${formatBillions(j.revenueBillions)} in total revenue.${comparisonNote}`,
      metricValue: round(sharePct, 2),
      metricFormatted: `${sharePct.toFixed(1)}% of rev (${formatBillions(debtInt)})`,
      baselineValue: round(j.revenueBillions, 3),
      baselineFormatted: `${formatBillions(j.revenueBillions)} revenue`,
      deltaPct: round(sharePct, 1),
      contentAngle: `Translate the debt-service share into taxpayer terms: ${sharePct.toFixed(1)} cents of every revenue dollar${perCapitaNote} went to interest charges in FY ${j.financialYear}.${comparisonNote}`,
      caveat:
        "Debt-service burdens reflect both accumulated net debt and interest-rate refinancing cycles. Assess alongside net debt-to-GDP, nominal GDP growth, and whether borrowing financed long-lived capital assets or operating deficits.",
      citations: buildCitations(j),
      webPath: j.webPath,
    };
  });
}

function detectDeficitPressure(
  latestJurisdictions: NormalizedJurisdiction[],
): SpendingAnomaly[] {
  const anomalies: SpendingAnomaly[] = [];

  for (const j of latestJurisdictions) {
    if (j.surplusDeficitBillions >= 0 || j.revenueBillions <= 0) continue;

    const deficitBillions = Math.abs(j.surplusDeficitBillions);
    const deficitPctOfRev = (deficitBillions / j.revenueBillions) * 100;
    if (deficitPctOfRev < 5) continue;

    const severity: AnomalySeverity =
      deficitPctOfRev >= 10 ? "high" : deficitPctOfRev >= 7 ? "medium" : "low";
    const score = round(
      clamp(58 + Math.min(36, deficitPctOfRev * 1.9), 0, 96),
      1,
    );

    const perCapitaDeficit =
      j.population && j.population > 0
        ? Math.round((deficitBillions * 1_000_000_000) / j.population)
        : null;
    const perCapitaClause =
      perCapitaDeficit !== null
        ? ` (${formatCad(perCapitaDeficit)} per resident)`
        : "";

    anomalies.push({
      id: `deficit_pressure:${j.id}`,
      category: "deficit_pressure",
      severity,
      score,
      level: j.level,
      jurisdictionId: j.id,
      jurisdictionName: j.name,
      financialYear: j.financialYear,
      headline: `${j.name} ran a ${formatBillions(deficitBillions)} deficit (${deficitPctOfRev.toFixed(1)}% of revenue) in FY ${j.financialYear}`,
      summary: `${j.name} spent ${formatBillions(j.spendingBillions)} against ${formatBillions(j.revenueBillions)} in revenue during FY ${j.financialYear}, leaving a ${formatBillions(deficitBillions)} shortfall${perCapitaClause} equal to ${deficitPctOfRev.toFixed(1)}% of total revenue.`,
      metricValue: round(deficitPctOfRev, 2),
      metricFormatted: `${deficitPctOfRev.toFixed(1)}% of rev (-${formatBillions(deficitBillions)})`,
      baselineValue: round(j.revenueBillions, 3),
      baselineFormatted: `${formatBillions(j.revenueBillions)} revenue`,
      deltaPct: round(-deficitPctOfRev, 1),
      contentAngle: `Break down whether ${j.name}'s ${formatBillions(deficitBillions)} deficit reflects cyclical revenue softening, rising debt charges, or structural program growth relative to peer jurisdictions.`,
      caveat:
        "Public Accounts deficits use full accrual accounting (including non-cash amortization, pension/actuarial adjustments, and one-time contingent liabilities) and can diverge from single-year cash flow or structural multi-year fiscal paths.",
      citations: buildCitations(j),
      webPath: j.webPath,
    });
  }

  return anomalies;
}

function detectPropertyTaxOutliers(
  latestJurisdictions: NormalizedJurisdiction[],
): SpendingAnomaly[] {
  const cities = latestJurisdictions.filter(
    (j) =>
      j.level === "municipal" &&
      j.propertyTaxPerCapitaCad !== null &&
      j.propertyTaxPerCapitaCad > 0,
  );
  if (cities.length < 2) return [];

  const medianPropTax = median(cities.map((c) => c.propertyTaxPerCapitaCad!));
  if (medianPropTax <= 0) return [];

  const anomalies: SpendingAnomaly[] = [];

  for (const city of cities) {
    const value = city.propertyTaxPerCapitaCad!;
    const deltaPct = ((value - medianPropTax) / medianPropTax) * 100;
    if (Math.abs(deltaPct) < 20) continue;

    const above = deltaPct > 0;
    const absDelta = Math.abs(deltaPct);
    const severity: AnomalySeverity =
      absDelta >= 35 ? "high" : absDelta >= 25 ? "medium" : "low";
    const score = round(clamp(48 + Math.min(34, absDelta * 0.85), 0, 88), 1);

    const propTaxRevStr =
      city.propertyTaxRevenueBillions !== null
        ? ` (${formatBillions(city.propertyTaxRevenueBillions)} total property tax revenue)`
        : "";

    anomalies.push({
      id: `property_tax_outlier:${city.id}`,
      category: "property_tax_outlier",
      severity,
      score,
      level: city.level,
      jurisdictionId: city.id,
      jurisdictionName: city.name,
      financialYear: city.financialYear,
      headline: `${city.name} collects ${formatCad(value)}/capita in property tax — ${absDelta.toFixed(1)}% ${above ? "above" : "below"} tracked city median`,
      summary: `${city.name} recorded ${formatCad(value)} per resident in property taxation in FY ${city.financialYear}${propTaxRevStr}, compared with a ${formatCad(medianPropTax)} median across ${cities.length} tracked municipalities with property tax breakdowns.`,
      metricValue: value,
      metricFormatted: `${formatCad(value)}/capita`,
      baselineValue: Math.round(medianPropTax),
      baselineFormatted: `${formatCad(medianPropTax)}/capita (${cities.length}-city median)`,
      deltaPct: round(deltaPct, 1),
      contentAngle: `Disentangle how much of ${city.name}'s ${formatCad(value)}/capita property tax figure comes from residential levies versus commercial/industrial assessment bases and pass-through provincial or regional requisitions.`,
      caveat:
        "Per-capita property tax figures include both residential and commercial/industrial taxes and, in cities such as Vancouver, can include provincial education and regional authority requisitions collected through city billing. High commercial assessment density or commuter inflows lift per-resident totals without directly reflecting household tax rates.",
      citations: buildCitations(city),
      webPath: city.webPath,
    });
  }

  return anomalies;
}

function detectDataReconciliationDrift(
  jurisdictions: NormalizedJurisdiction[],
  validationReports: ValidationReport[],
): SpendingAnomaly[] {
  const byId = new Map(jurisdictions.map((j) => [j.id, j]));
  const anomalies: SpendingAnomaly[] = [];

  const driftCheckCodes = new Set([
    "summary_matches_sankey_spending",
    "spending_tree_reconciles",
    "revenue_tree_reconciles",
    "ministries_sum_reconciles",
  ]);

  for (const report of validationReports) {
    const j = byId.get(report.id);
    if (!j) continue;

    for (const check of report.checks) {
      if (
        !driftCheckCodes.has(check.code) ||
        check.diffPct === undefined ||
        check.diffPct <= 1.0
      ) {
        continue;
      }

      const diffPct = check.diffPct;
      const severity: AnomalySeverity =
        diffPct >= 10 ? "high" : diffPct >= 3 ? "medium" : "low";
      const score = round(
        clamp(40 + Math.min(40, Math.log1p(diffPct) * 7.5), 0, 85),
        1,
      );

      const expectedNum =
        typeof check.expected === "number" ? check.expected : undefined;
      const actualNum =
        typeof check.actual === "number" ? check.actual : diffPct;

      const labelMap: Record<string, string> = {
        summary_matches_sankey_spending:
          "summary.json total vs sankey.json spending",
        spending_tree_reconciles: "sankey.json spending leaves vs total",
        revenue_tree_reconciles: "sankey.json revenue leaves vs total",
        ministries_sum_reconciles:
          "summary.json ministries sum vs summary total",
      };
      const checkLabel = labelMap[check.code] ?? check.code;

      anomalies.push({
        id: `data_reconciliation_drift:${report.id}:${check.code}`,
        category: "data_reconciliation_drift",
        severity,
        score,
        level: j.level,
        jurisdictionId: j.id,
        jurisdictionName: j.name,
        financialYear: j.financialYear,
        headline: `Data reconciliation drift (${diffPct.toFixed(1)}%) in ${j.name} ${j.year}: ${checkLabel}`,
        summary: `Repository audit found a ${diffPct.toFixed(2)}% discrepancy in ${report.path}: ${check.message}.`,
        metricValue: round(actualNum, 4),
        metricFormatted:
          typeof check.actual === "number"
            ? `${formatBillions(check.actual)} (${diffPct.toFixed(1)}% drift)`
            : `${diffPct.toFixed(1)}% drift`,
        baselineValue:
          expectedNum !== undefined ? round(expectedNum, 4) : undefined,
        baselineFormatted:
          expectedNum !== undefined ? formatBillions(expectedNum) : undefined,
        deltaPct: round(diffPct, 2),
        contentAngle: `Data QA action item for Product & Data: reconcile ${report.path}/summary.json and sankey.json against the audited primary source before quoting sub-totals externally.`,
        caveat:
          "This flag reflects an internal reconciliation discrepancy in the Canada Spends dataset (such as unit scaling or operating vs consolidated scope mismatch), not an error in government financial statements.",
        citations: buildCitations(j),
        webPath: j.webPath,
      });
    }
  }

  return anomalies;
}

export function sortAnomalies(anomalies: SpendingAnomaly[]): SpendingAnomaly[] {
  return [...anomalies].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (SEVERITY_RANK[b.severity] !== SEVERITY_RANK[a.severity]) {
      return SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity];
    }
    const aDelta = Math.abs(a.deltaPct ?? 0);
    const bDelta = Math.abs(b.deltaPct ?? 0);
    if (bDelta !== aDelta) return bDelta - aDelta;
    return a.id.localeCompare(b.id);
  });
}

export function detectMacroAnomaliesFromData(
  jurisdictions: NormalizedJurisdiction[],
  validationReports: ValidationReport[],
  options: MacroAnomalyOptions = {},
): SpendingAnomaly[] {
  const seriesMap = groupSeriesByJurisdiction(jurisdictions);
  const latestJurisdictions = getLatestByJurisdiction(jurisdictions);

  const raw: SpendingAnomaly[] = [
    ...detectYoYTotalSpendingJumps(seriesMap),
    ...detectYoYDepartmentSurges(seriesMap),
    ...detectPerCapitaPeerOutliers(latestJurisdictions),
    ...detectDebtServiceBurden(latestJurisdictions),
    ...detectDeficitPressure(latestJurisdictions),
    ...detectPropertyTaxOutliers(latestJurisdictions),
    ...(options.includeDataAudit
      ? detectDataReconciliationDrift(jurisdictions, validationReports)
      : []),
  ];

  let filtered = raw;
  if (options.level) {
    filtered = filtered.filter((a) => a.level === options.level);
  }
  if (options.severity) {
    filtered = filtered.filter((a) => a.severity === options.severity);
  }
  if (options.category) {
    filtered = filtered.filter((a) => a.category === options.category);
  }

  const sorted = sortAnomalies(filtered);
  if (options.limit !== undefined && options.limit > 0) {
    return sorted.slice(0, options.limit);
  }
  return sorted;
}

export function detectMacroAnomalies(
  options: MacroAnomalyOptions = {},
): SpendingAnomaly[] {
  const jurisdictions = loadAllJurisdictions();
  const validationReports = options.includeDataAudit
    ? validateAllJurisdictions()
    : [];
  return detectMacroAnomaliesFromData(
    jurisdictions,
    validationReports,
    options,
  );
}
