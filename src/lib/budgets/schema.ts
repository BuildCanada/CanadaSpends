export type JurisdictionLevel = "federal" | "provincial" | "municipal";

export interface BudgetSourceRef {
  label: string;
  url: string;
  scope?: string;
}

export interface BudgetSankeyNode {
  id?: string;
  name?: string;
  displayName?: string;
  amount?: number;
  children?: BudgetSankeyNode[];
}

export interface BudgetSankeyInput {
  total: number;
  spending: number;
  revenue: number;
  population?: number;
  spending_data: BudgetSankeyNode;
  revenue_data: BudgetSankeyNode;
}

export interface BudgetMinistrySummary {
  name: string;
  slug: string;
  totalSpending: number;
  totalSpendingFormatted?: string;
  percentage?: number;
  percentageFormatted?: string;
}

export interface BudgetSummaryInput {
  name: string;
  financialYear: string;
  source?: string;
  sources?: BudgetSourceRef[];
  totalProvincialSpending: number | string;
  totalProvincialSpendingFormatted?: string;
  totalEmployees?: number | string | null;
  netDebt?: number | string | null;
  totalDebt?: number | string | null;
  debtInterest?: number | string | null;
  population?: number | string | null;
  budgetBalance?: number | null;
  budgetBalanceFormatted?: string | null;
  perCapitaSpending?: number | null;
  propertyTaxPerCapita?: number | null;
  propertyTaxRevenue?: number | null;
  propertyTaxRevenueFormatted?: string | null;
  ministries?: BudgetMinistrySummary[];
  methodology?: string;
  credits?: string;
  generatedAt?: string;
}

export interface NormalizedCategory {
  name: string;
  slug: string;
  amountBillions: number;
  shareOfTotalPct: number;
  children?: NormalizedCategory[];
}

export interface NormalizedJurisdiction {
  /** Unique identifier e.g. "federal/canada/2024", "provincial/ontario/2025", "municipal/ontario/toronto/2024" */
  id: string;
  level: JurisdictionLevel;
  /** Province slug (for provincial & municipal) or "canada" for federal */
  province: string;
  /** Jurisdiction slug (e.g. "ontario", "toronto", "canada") */
  slug: string;
  /** Display name (e.g. "Ontario", "Toronto", "Government of Canada") */
  name: string;
  /** Folder year key e.g. "2025", "2024" */
  year: string;
  /** Fiscal year label e.g. "2024-25", "2024" */
  financialYear: string;
  /** Primary source URL */
  sourceUrl: string;
  sources: BudgetSourceRef[];
  /** Totals in CAD billions */
  revenueBillions: number;
  spendingBillions: number;
  summarySpendingBillions: number;
  surplusDeficitBillions: number;
  /** Population and source tag */
  population: number | null;
  populationSource: "summary" | "statcan_2024" | null;
  /** Derived fiscal ratios */
  perCapitaSpendingCad: number | null;
  perCapitaRevenueCad: number | null;
  debtInterestBillions: number | null;
  debtInterestShareOfRevenuePct: number | null;
  netDebtBillions: number | null;
  totalDebtBillions: number | null;
  netDebtPerCapitaCad: number | null;
  totalEmployees: number | null;
  propertyTaxRevenueBillions: number | null;
  propertyTaxPerCapitaCad: number | null;
  /** Normalized top-level spending ministries/departments & revenue streams */
  departments: NormalizedCategory[];
  revenueStreams: NormalizedCategory[];
  /** Relative URL path on Canada Spends (without locale prefix) */
  webPath: string;
  methodology?: string;
}

export type ValidationSeverity = "pass" | "warn" | "error";

export interface ValidationCheck {
  code: string;
  severity: ValidationSeverity;
  message: string;
  expected?: number | string;
  actual?: number | string;
  diffPct?: number;
}

export interface ValidationReport {
  id: string;
  path: string;
  ok: boolean;
  errorCount: number;
  warningCount: number;
  checks: ValidationCheck[];
}

/**
 * Official Statistics Canada population estimates (2024 Q3/Q4 demographic estimates
 * and municipal census/2024 estimates) used when summary.json does not specify population.
 * Source: https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1710000901
 */
export const STATCAN_POPULATION_FALLBACK: Record<string, number> = {
  // Federal
  "federal:canada": 41_288_599,
  // Provinces & Territories (StatCan Table 17-10-0009-01, 2024)
  "provincial:ontario": 16_124_116,
  "provincial:quebec": 9_056_044,
  "provincial:british-columbia": 5_698_430,
  "provincial:alberta": 4_888_723,
  "provincial:manitoba": 1_494_301,
  "provincial:saskatchewan": 1_239_865,
  "provincial:nova-scotia": 1_076_374,
  "provincial:new-brunswick": 854_355,
  "provincial:newfoundland-and-labrador": 545_247,
  "provincial:prince-edward-island": 178_550,
  "provincial:northwest-territories": 44_731,
  "provincial:yukon": 46_704,
  "provincial:nunavut": 41_159,
  // Major Municipalities (2024 estimates / city annual report figures)
  "municipal:toronto": 3_110_000,
  "municipal:montreal": 1_825_208,
  "municipal:calgary": 1_495_000,
  "municipal:edmonton": 1_151_635,
  "municipal:ottawa": 1_120_000,
  "municipal:winnipeg": 834_678,
  "municipal:vancouver": 663_000,
  "municipal:halifax": 503_000,
};

export function parseNumeric(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === "string") {
    const cleaned = value.replace(/[$,\s]/g, "").trim();
    if (!cleaned) return null;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function formatBillions(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  if (abs >= 1) {
    return `${sign}$${abs.toFixed(2).replace(/\.00$/, "")}B`;
  }
  return `${sign}$${(abs * 1000).toFixed(1).replace(/\.0$/, "")}M`;
}

export function sumSankeyNode(node?: BudgetSankeyNode | null): number {
  if (!node) return 0;
  if (Array.isArray(node.children) && node.children.length > 0) {
    return node.children.reduce((acc, child) => acc + sumSankeyNode(child), 0);
  }
  return typeof node.amount === "number" && Number.isFinite(node.amount)
    ? node.amount
    : 0;
}

function getNodeLabel(node: BudgetSankeyNode): string {
  return (node.displayName || node.name || node.id || "").trim();
}

function extractTopCategories(
  root: BudgetSankeyNode | undefined,
  totalBillions: number,
): NormalizedCategory[] {
  if (!root?.children || root.children.length === 0) return [];
  const denom = totalBillions > 0 ? totalBillions : sumSankeyNode(root);
  return root.children
    .map((child) => {
      const name = getNodeLabel(child);
      const amountBillions = Number(sumSankeyNode(child).toFixed(6));
      const shareOfTotalPct =
        denom > 0 ? Number(((amountBillions / denom) * 100).toFixed(2)) : 0;
      const subChildren =
        child.children && child.children.length > 0
          ? child.children.map((sub) => {
              const subName = getNodeLabel(sub);
              const subAmt = Number(sumSankeyNode(sub).toFixed(6));
              return {
                name: subName,
                slug: slugify(subName),
                amountBillions: subAmt,
                shareOfTotalPct:
                  denom > 0 ? Number(((subAmt / denom) * 100).toFixed(2)) : 0,
              };
            })
          : undefined;
      return {
        name,
        slug: slugify(name),
        amountBillions,
        shareOfTotalPct,
        ...(subChildren ? { children: subChildren } : {}),
      };
    })
    .sort((a, b) => b.amountBillions - a.amountBillions);
}

function findPropertyTaxRevenue(
  level: JurisdictionLevel,
  summary: BudgetSummaryInput,
  sankey: BudgetSankeyInput,
): number | null {
  if (level !== "municipal") return null;
  const fromSummary = parseNumeric(summary.propertyTaxRevenue);
  if (fromSummary !== null && fromSummary > 0) return fromSummary;

  const children = sankey.revenue_data?.children ?? [];
  const match = children.find((c) => {
    const label = getNodeLabel(c).toLowerCase();
    return (
      label.includes("property tax") ||
      label.includes("municipal tax") ||
      label.includes("taxation")
    );
  });
  if (!match) return null;
  const sum = sumSankeyNode(match);
  return sum > 0 ? Number(sum.toFixed(6)) : null;
}

export function normalizeJurisdiction(params: {
  level: JurisdictionLevel;
  province: string;
  slug: string;
  year: string;
  summary: BudgetSummaryInput;
  sankey: BudgetSankeyInput;
}): NormalizedJurisdiction {
  const { level, province, slug, year, summary, sankey } = params;

  const revenueBillions = Number((sankey.revenue ?? 0).toFixed(6));
  const spendingBillions = Number((sankey.spending ?? 0).toFixed(6));
  const summarySpendingBillions = Number(
    (parseNumeric(summary.totalProvincialSpending) ?? spendingBillions).toFixed(
      6,
    ),
  );
  const surplusDeficitBillions = Number(
    (revenueBillions - spendingBillions).toFixed(6),
  );

  const summaryPop =
    parseNumeric(summary.population) ?? parseNumeric(sankey.population);
  const fallbackKey = `${level}:${slug}`;
  const fallbackPop = STATCAN_POPULATION_FALLBACK[fallbackKey] ?? null;
  const population =
    summaryPop && summaryPop > 0
      ? Math.round(summaryPop)
      : fallbackPop
        ? Math.round(fallbackPop)
        : null;
  const populationSource =
    summaryPop && summaryPop > 0
      ? "summary"
      : fallbackPop
        ? "statcan_2024"
        : null;

  const perCapitaSpendingCad =
    population && population > 0
      ? Math.round((spendingBillions * 1_000_000_000) / population)
      : null;
  const perCapitaRevenueCad =
    population && population > 0
      ? Math.round((revenueBillions * 1_000_000_000) / population)
      : null;

  const debtInterestBillions = parseNumeric(summary.debtInterest);
  const netDebtBillions = parseNumeric(summary.netDebt);
  const totalDebtBillions = parseNumeric(summary.totalDebt);

  const debtInterestShareOfRevenuePct =
    debtInterestBillions !== null && revenueBillions > 0
      ? Number(((debtInterestBillions / revenueBillions) * 100).toFixed(2))
      : null;

  const netDebtPerCapitaCad =
    netDebtBillions !== null && population && population > 0
      ? Math.round((netDebtBillions * 1_000_000_000) / population)
      : null;

  const propertyTaxRevenueBillions = findPropertyTaxRevenue(
    level,
    summary,
    sankey,
  );
  const propertyTaxPerCapitaCad =
    propertyTaxRevenueBillions !== null && population && population > 0
      ? Math.round((propertyTaxRevenueBillions * 1_000_000_000) / population)
      : null;

  const sources: BudgetSourceRef[] =
    Array.isArray(summary.sources) && summary.sources.length > 0
      ? summary.sources
      : summary.source
        ? [
            {
              label: `${summary.name} Public Accounts (${summary.financialYear})`,
              url: summary.source,
            },
          ]
        : [];
  const sourceUrl = summary.source || sources[0]?.url || "";

  const id =
    level === "municipal"
      ? `municipal/${province}/${slug}/${year}`
      : level === "provincial"
        ? `provincial/${slug}/${year}`
        : `federal/${slug}/${year}`;

  const webPath =
    level === "municipal"
      ? `/municipal/${province}/${slug}/${year}`
      : level === "provincial"
        ? `/provincial/${slug}/${year}`
        : `/federal/spending`;

  return {
    id,
    level,
    province,
    slug,
    name: summary.name,
    year,
    financialYear: summary.financialYear,
    sourceUrl,
    sources,
    revenueBillions,
    spendingBillions,
    summarySpendingBillions,
    surplusDeficitBillions,
    population,
    populationSource,
    perCapitaSpendingCad,
    perCapitaRevenueCad,
    debtInterestBillions,
    debtInterestShareOfRevenuePct,
    netDebtBillions,
    totalDebtBillions,
    netDebtPerCapitaCad,
    totalEmployees: parseNumeric(summary.totalEmployees),
    propertyTaxRevenueBillions,
    propertyTaxPerCapitaCad,
    departments: extractTopCategories(sankey.spending_data, spendingBillions),
    revenueStreams: extractTopCategories(sankey.revenue_data, revenueBillions),
    webPath,
    methodology: summary.methodology,
  };
}

export interface ValidationOptions {
  /** Warning threshold for reconciliation drift percentage (default 0.5%) */
  warnTolerancePct?: number;
  /** Hard error threshold for reconciliation drift percentage (default 2.0%) */
  errorTolerancePct?: number;
  /** When true, require strict <= 0.5% reconciliation everywhere (used for newly ingested data) */
  strict?: boolean;
}

function pctDiff(actual: number, expected: number): number {
  if (expected === 0) return actual === 0 ? 0 : 100;
  return Number(
    ((Math.abs(actual - expected) / Math.abs(expected)) * 100).toFixed(3),
  );
}

function walkLeaves(
  node: BudgetSankeyNode | undefined,
  visit: (node: BudgetSankeyNode, path: string[]) => void,
  path: string[] = [],
) {
  if (!node) return;
  const label = getNodeLabel(node);
  const nextPath = [...path, label];
  if (Array.isArray(node.children) && node.children.length > 0) {
    for (const child of node.children) {
      walkLeaves(child, visit, nextPath);
    }
  } else {
    visit(node, nextPath);
  }
}

export function validateJurisdictionBudget(
  id: string,
  dirPath: string,
  summary: BudgetSummaryInput,
  sankey: BudgetSankeyInput,
  options: ValidationOptions = {},
): ValidationReport {
  const warnTol = options.strict ? 0.25 : (options.warnTolerancePct ?? 0.5);
  const errTol = options.strict ? 0.5 : (options.errorTolerancePct ?? 2.0);

  const checks: ValidationCheck[] = [];

  // 1. Required metadata & source URL
  const hasName =
    typeof summary.name === "string" && summary.name.trim().length > 0;
  const hasFY =
    typeof summary.financialYear === "string" &&
    summary.financialYear.trim().length > 0;
  const primaryUrl =
    summary.source ||
    (Array.isArray(summary.sources) ? summary.sources[0]?.url : "");
  const validSource =
    typeof primaryUrl === "string" && /^https?:\/\/.+/.test(primaryUrl.trim());

  checks.push({
    code: "metadata_required",
    severity: hasName && hasFY ? "pass" : "error",
    message:
      hasName && hasFY
        ? `Metadata present (${summary.name}, FY ${summary.financialYear})`
        : "Missing required name or financialYear in summary.json",
  });

  checks.push({
    code: "source_url_valid",
    severity: validSource ? "pass" : "error",
    message: validSource
      ? `Primary source URL verified: ${primaryUrl}`
      : "Missing or invalid official source URL in summary.json",
    actual: primaryUrl || "(missing)",
  });

  // 2. Positive headline totals
  const spending = parseNumeric(sankey.spending);
  const revenue = parseNumeric(sankey.revenue);
  const total = parseNumeric(sankey.total);
  const summarySpending = parseNumeric(summary.totalProvincialSpending);

  checks.push({
    code: "totals_positive",
    severity:
      spending !== null && spending > 0 && revenue !== null && revenue > 0
        ? "pass"
        : "error",
    message:
      spending !== null && spending > 0 && revenue !== null && revenue > 0
        ? `Positive totals: spending=$${spending.toFixed(3)}B, revenue=$${revenue.toFixed(3)}B`
        : "sankey.spending and sankey.revenue must be positive finite numbers (in CAD billions)",
  });

  // 3. sankey.spending_data leaves sum to sankey.spending
  if (spending !== null && spending > 0) {
    const spendingLeavesSum = sumSankeyNode(sankey.spending_data);
    const diff = pctDiff(spendingLeavesSum, spending);
    checks.push({
      code: "spending_tree_reconciles",
      severity: diff <= warnTol ? "pass" : diff <= errTol ? "warn" : "error",
      message: `spending_data leaf sum ($${spendingLeavesSum.toFixed(4)}B) vs sankey.spending ($${spending.toFixed(4)}B): ${diff}% drift`,
      expected: Number(spending.toFixed(6)),
      actual: Number(spendingLeavesSum.toFixed(6)),
      diffPct: diff,
    });
  }

  // 4. sankey.revenue_data leaves sum to sankey.revenue
  if (revenue !== null && revenue > 0) {
    const revenueLeavesSum = sumSankeyNode(sankey.revenue_data);
    const diff = pctDiff(revenueLeavesSum, revenue);
    checks.push({
      code: "revenue_tree_reconciles",
      severity: diff <= warnTol ? "pass" : diff <= errTol ? "warn" : "error",
      message: `revenue_data leaf sum ($${revenueLeavesSum.toFixed(4)}B) vs sankey.revenue ($${revenue.toFixed(4)}B): ${diff}% drift`,
      expected: Number(revenue.toFixed(6)),
      actual: Number(revenueLeavesSum.toFixed(6)),
      diffPct: diff,
    });
  }

  // 5. summary.totalProvincialSpending reconciles with sankey.spending
  if (spending !== null && spending > 0 && summarySpending !== null) {
    const diff = pctDiff(summarySpending, spending);
    checks.push({
      code: "summary_matches_sankey_spending",
      severity: diff <= warnTol ? "pass" : diff <= errTol ? "warn" : "error",
      message: `summary.totalProvincialSpending ($${summarySpending.toFixed(4)}B) vs sankey.spending ($${spending.toFixed(4)}B): ${diff}% drift`,
      expected: Number(spending.toFixed(6)),
      actual: Number(summarySpending.toFixed(6)),
      diffPct: diff,
    });
  }

  // 6. summary.ministries sum reconciles with summary.totalProvincialSpending
  if (
    Array.isArray(summary.ministries) &&
    summary.ministries.length > 0 &&
    summarySpending !== null &&
    summarySpending > 0
  ) {
    const minSum = summary.ministries.reduce(
      (acc, m) => acc + (parseNumeric(m.totalSpending) ?? 0),
      0,
    );
    const diff = pctDiff(minSum, summarySpending);
    checks.push({
      code: "ministries_sum_reconciles",
      severity: diff <= warnTol ? "pass" : diff <= errTol ? "warn" : "error",
      message: `sum(summary.ministries) ($${minSum.toFixed(4)}B) vs summary.totalProvincialSpending ($${summarySpending.toFixed(4)}B): ${diff}% drift`,
      expected: Number(summarySpending.toFixed(6)),
      actual: Number(minSum.toFixed(6)),
      diffPct: diff,
    });
  }

  // 7. sankey.total >= min(spending, revenue) sanity
  if (total !== null && spending !== null && revenue !== null) {
    const expectedMax = Math.max(spending, revenue);
    const matchesMaxOrSpending =
      pctDiff(total, expectedMax) <= 1.0 || pctDiff(total, spending) <= 1.0;
    checks.push({
      code: "sankey_total_consistent",
      severity: matchesMaxOrSpending ? "pass" : "warn",
      message: matchesMaxOrSpending
        ? `sankey.total ($${total.toFixed(3)}B) consistent with spending/revenue`
        : `sankey.total ($${total.toFixed(3)}B) differs from max(spending, revenue) ($${expectedMax.toFixed(3)}B)`,
      expected: Number(expectedMax.toFixed(6)),
      actual: Number(total.toFixed(6)),
    });
  }

  // 8. Leaf integrity (no NaN, no missing names)
  const badLeaves: string[] = [];
  walkLeaves(sankey.spending_data, (leaf, p) => {
    if (
      !getNodeLabel(leaf) ||
      typeof leaf.amount !== "number" ||
      !Number.isFinite(leaf.amount)
    ) {
      badLeaves.push(`spending:${p.join(" > ")}`);
    }
  });
  walkLeaves(sankey.revenue_data, (leaf, p) => {
    if (
      !getNodeLabel(leaf) ||
      typeof leaf.amount !== "number" ||
      !Number.isFinite(leaf.amount)
    ) {
      badLeaves.push(`revenue:${p.join(" > ")}`);
    }
  });
  checks.push({
    code: "leaf_nodes_valid",
    severity: badLeaves.length === 0 ? "pass" : "error",
    message:
      badLeaves.length === 0
        ? "All spending and revenue leaf nodes have valid labels and finite amounts"
        : `Found ${badLeaves.length} invalid leaf node(s): ${badLeaves.slice(0, 3).join(", ")}`,
  });

  // 9. Numeric type cleanliness check (strict mode flags stringified numbers like "74.149")
  const hasStringTotal = typeof summary.totalProvincialSpending === "string";
  checks.push({
    code: "typed_numeric_totals",
    severity: !hasStringTotal ? "pass" : options.strict ? "error" : "warn",
    message: !hasStringTotal
      ? "summary.totalProvincialSpending is stored as a JSON number"
      : "summary.totalProvincialSpending is a string; prefer a JSON number",
  });

  const errorCount = checks.filter((c) => c.severity === "error").length;
  const warningCount = checks.filter((c) => c.severity === "warn").length;

  return {
    id,
    path: dirPath,
    ok: errorCount === 0,
    errorCount,
    warningCount,
    checks,
  };
}
