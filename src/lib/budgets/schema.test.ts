import { describe, expect, it } from "vitest";
import {
  BudgetSankeyInput,
  BudgetSummaryInput,
  STATCAN_POPULATION_FALLBACK,
  formatBillions,
  normalizeJurisdiction,
  parseNumeric,
  slugify,
  sumSankeyNode,
  validateJurisdictionBudget,
} from "./schema";

function makeValidBudget(): {
  summary: BudgetSummaryInput;
  sankey: BudgetSankeyInput;
} {
  return {
    summary: {
      name: "Test Province",
      financialYear: "2024-25",
      source: "https://example.gov.ca/public-accounts-2024-25",
      totalProvincialSpending: 100,
      totalProvincialSpendingFormatted: "$100B",
      totalEmployees: "42,500",
      netDebt: 120,
      totalDebt: 150,
      debtInterest: 6,
      population: 5_000_000,
      ministries: [
        { name: "Health", slug: "health", totalSpending: 45 },
        { name: "Education", slug: "education", totalSpending: 30 },
        {
          name: "Other Ministries",
          slug: "other-ministries",
          totalSpending: 25,
        },
      ],
      methodology: "Consolidated summary basis.",
    },
    sankey: {
      total: 105,
      spending: 100,
      revenue: 105,
      spending_data: {
        name: "Spending",
        children: [
          {
            name: "Health",
            children: [
              { name: "Hospitals", amount: 30 },
              { name: "Physicians", amount: 15 },
            ],
          },
          { name: "Education", amount: 30 },
          { name: "Other Ministries", amount: 25 },
        ],
      },
      revenue_data: {
        name: "Revenue",
        children: [
          { name: "Personal Income Tax", amount: 50 },
          { name: "Corporate Income Tax", amount: 20 },
          { name: "Federal Transfers", amount: 35 },
        ],
      },
    },
  };
}

describe("parseNumeric", () => {
  it("returns finite numbers as-is and rejects non-finite numbers", () => {
    expect(parseNumeric(0)).toBe(0);
    expect(parseNumeric(74.149)).toBe(74.149);
    expect(parseNumeric(-12.5)).toBe(-12.5);
    expect(parseNumeric(Number.NaN)).toBeNull();
    expect(parseNumeric(Number.POSITIVE_INFINITY)).toBeNull();
    expect(parseNumeric(Number.NEGATIVE_INFINITY)).toBeNull();
  });

  it("parses formatted numeric strings with currency symbols, commas, and whitespace", () => {
    expect(parseNumeric("74.149")).toBe(74.149);
    expect(parseNumeric("30,500")).toBe(30500);
    expect(parseNumeric("  $1,234.56  ")).toBe(1234.56);
    expect(parseNumeric("-$45.2")).toBe(-45.2);
  });

  it("returns null for empty, non-numeric, or non-primitive values", () => {
    expect(parseNumeric("")).toBeNull();
    expect(parseNumeric("   ")).toBeNull();
    expect(parseNumeric("N/A")).toBeNull();
    expect(parseNumeric("$")).toBeNull();
    expect(parseNumeric(null)).toBeNull();
    expect(parseNumeric(undefined)).toBeNull();
    expect(parseNumeric({})).toBeNull();
    expect(parseNumeric(true)).toBeNull();
  });
});

describe("slugify", () => {
  it("normalizes casing, ampersands, diacritics, and punctuation", () => {
    expect(slugify("Health & Wellness")).toBe("health-and-wellness");
    expect(slugify("Children, Community and Social Services")).toBe(
      "children-community-and-social-services",
    );
    expect(slugify("Santé et Services sociaux")).toBe(
      "sante-et-services-sociaux",
    );
    expect(slugify("Québec / Montréal")).toBe("quebec-montreal");
    expect(slugify("  ---Office of the Premier!---  ")).toBe(
      "office-of-the-premier",
    );
  });
});

describe("formatBillions", () => {
  it("formats values >= $1B in billions and strips .00", () => {
    expect(formatBillions(1)).toBe("$1B");
    expect(formatBillions(513.94)).toBe("$513.94B");
    expect(formatBillions(74.1)).toBe("$74.10B");
    expect(formatBillions(-2.5)).toBe("-$2.50B");
    expect(formatBillions(-10)).toBe("-$10B");
  });

  it("formats values < $1B in millions and strips .0", () => {
    expect(formatBillions(0.45)).toBe("$450M");
    expect(formatBillions(0.1234)).toBe("$123.4M");
    expect(formatBillions(-0.085)).toBe("-$85M");
    expect(formatBillions(0)).toBe("$0M");
  });
});

describe("sumSankeyNode", () => {
  it("handles null, undefined, leaves, and nested hierarchies", () => {
    expect(sumSankeyNode(null)).toBe(0);
    expect(sumSankeyNode(undefined)).toBe(0);
    expect(sumSankeyNode({ name: "Leaf", amount: 12.5 })).toBe(12.5);
    expect(
      sumSankeyNode({
        name: "Root",
        children: [
          {
            name: "Branch A",
            children: [
              { name: "Sub 1", amount: 10 },
              { name: "Recovery", amount: -1.5 },
            ],
          },
          { name: "Leaf B", amount: 5.25 },
        ],
      }),
    ).toBeCloseTo(13.75, 10);
  });

  it("prefers children sum over parent amount and ignores non-finite leaf amounts", () => {
    expect(
      sumSankeyNode({
        name: "Parent",
        amount: 999,
        children: [
          { name: "A", amount: 3 },
          { name: "B", amount: 4 },
        ],
      }),
    ).toBe(7);

    expect(
      sumSankeyNode({
        name: "Root",
        children: [
          { name: "Valid", amount: 10 },
          { name: "Bad NaN", amount: Number.NaN },
          { name: "Bad Inf", amount: Number.POSITIVE_INFINITY },
          { name: "Empty children", children: [] },
        ],
      }),
    ).toBe(10);
  });
});

describe("normalizeJurisdiction", () => {
  it("normalizes provincial jurisdiction with explicit summary population and derived fiscal ratios", () => {
    const { summary, sankey } = makeValidBudget();
    const normalized = normalizeJurisdiction({
      level: "provincial",
      province: "ontario",
      slug: "ontario",
      year: "2025",
      summary,
      sankey,
    });

    expect(normalized.id).toBe("provincial/ontario/2025");
    expect(normalized.webPath).toBe("/provincial/ontario/2025");
    expect(normalized.spendingBillions).toBe(100);
    expect(normalized.revenueBillions).toBe(105);
    expect(normalized.surplusDeficitBillions).toBe(5);
    expect(normalized.population).toBe(5_000_000);
    expect(normalized.populationSource).toBe("summary");
    expect(normalized.perCapitaSpendingCad).toBe(20_000);
    expect(normalized.perCapitaRevenueCad).toBe(21_000);
    expect(normalized.debtInterestBillions).toBe(6);
    expect(normalized.debtInterestShareOfRevenuePct).toBeCloseTo(5.71, 2);
    expect(normalized.netDebtBillions).toBe(120);
    expect(normalized.netDebtPerCapitaCad).toBe(24_000);
    expect(normalized.totalEmployees).toBe(42_500);
    expect(normalized.propertyTaxRevenueBillions).toBeNull();
    expect(normalized.propertyTaxPerCapitaCad).toBeNull();
    expect(normalized.sources).toHaveLength(1);
    expect(normalized.sources[0]?.url).toBe(summary.source);

    // Departments sorted descending by amount with nested children preserved
    expect(normalized.departments.map((d) => d.name)).toEqual([
      "Health",
      "Education",
      "Other Ministries",
    ]);
    expect(normalized.departments[0]?.shareOfTotalPct).toBe(45);
    expect(normalized.departments[0]?.children).toHaveLength(2);
    expect(normalized.revenueStreams[0]?.name).toBe("Personal Income Tax");
  });

  it("falls back to STATCAN_POPULATION_FALLBACK when summary and sankey omit population", () => {
    const { summary, sankey } = makeValidBudget();
    delete summary.population;
    const normalized = normalizeJurisdiction({
      level: "provincial",
      province: "alberta",
      slug: "alberta",
      year: "2025",
      summary,
      sankey,
    });

    expect(normalized.population).toBe(
      STATCAN_POPULATION_FALLBACK["provincial:alberta"],
    );
    expect(normalized.populationSource).toBe("statcan_2024");
  });

  it("returns null population and per-capita ratios for unknown slugs without population", () => {
    const { summary, sankey } = makeValidBudget();
    delete summary.population;
    const normalized = normalizeJurisdiction({
      level: "provincial",
      province: "atlantis",
      slug: "atlantis",
      year: "2025",
      summary,
      sankey,
    });

    expect(normalized.population).toBeNull();
    expect(normalized.populationSource).toBeNull();
    expect(normalized.perCapitaSpendingCad).toBeNull();
    expect(normalized.perCapitaRevenueCad).toBeNull();
    expect(normalized.netDebtPerCapitaCad).toBeNull();
  });

  it("computes municipal webPath, id, and detects property tax revenue from sankey when absent in summary", () => {
    const { summary, sankey } = makeValidBudget();
    summary.name = "City of Toronto";
    summary.population = 3_000_000;
    sankey.spending = 15;
    sankey.revenue = 15;
    sankey.total = 15;
    sankey.revenue_data = {
      name: "Revenue",
      children: [
        { name: "Property Taxes", amount: 6 },
        { name: "User Fees", amount: 5 },
        { name: "Government Grants", amount: 4 },
      ],
    };

    const normalized = normalizeJurisdiction({
      level: "municipal",
      province: "ontario",
      slug: "toronto",
      year: "2024",
      summary,
      sankey,
    });

    expect(normalized.id).toBe("municipal/ontario/toronto/2024");
    expect(normalized.webPath).toBe("/municipal/ontario/toronto/2024");
    expect(normalized.propertyTaxRevenueBillions).toBe(6);
    expect(normalized.propertyTaxPerCapitaCad).toBe(2000);
  });

  it("uses federal webPath for federal level", () => {
    const { summary, sankey } = makeValidBudget();
    const normalized = normalizeJurisdiction({
      level: "federal",
      province: "canada",
      slug: "canada",
      year: "2024",
      summary,
      sankey,
    });

    expect(normalized.id).toBe("federal/canada/2024");
    expect(normalized.webPath).toBe("/federal/spending");
  });
});

describe("validateJurisdictionBudget", () => {
  it("passes cleanly with zero warnings and zero errors in both default and strict mode", () => {
    const { summary, sankey } = makeValidBudget();
    const defaultReport = validateJurisdictionBudget(
      "provincial/test/2025",
      "data/provincial/test/2025",
      summary,
      sankey,
    );
    expect(defaultReport.ok).toBe(true);
    expect(defaultReport.errorCount).toBe(0);
    expect(defaultReport.warningCount).toBe(0);

    const strictReport = validateJurisdictionBudget(
      "provincial/test/2025",
      "data/provincial/test/2025",
      summary,
      sankey,
      { strict: true },
    );
    expect(strictReport.ok).toBe(true);
    expect(strictReport.errorCount).toBe(0);
    expect(strictReport.warningCount).toBe(0);
  });

  it("warns on moderate drift (0.5% - 2.0%) in default mode and errors (> 0.5%) in strict mode", () => {
    const { summary, sankey } = makeValidBudget();
    // Introduce 1.0% spending tree drift: leaves sum to 101 vs sankey.spending 100
    sankey.spending_data.children![2].amount = 26;

    const defaultReport = validateJurisdictionBudget(
      "provincial/test/2025",
      "data/provincial/test/2025",
      summary,
      sankey,
    );
    const defaultCheck = defaultReport.checks.find(
      (c) => c.code === "spending_tree_reconciles",
    );
    expect(defaultReport.ok).toBe(true);
    expect(defaultCheck?.severity).toBe("warn");
    expect(defaultCheck?.diffPct).toBe(1);

    const strictReport = validateJurisdictionBudget(
      "provincial/test/2025",
      "data/provincial/test/2025",
      summary,
      sankey,
      { strict: true },
    );
    const strictCheck = strictReport.checks.find(
      (c) => c.code === "spending_tree_reconciles",
    );
    expect(strictReport.ok).toBe(false);
    expect(strictCheck?.severity).toBe("error");
  });

  it("errors on severe drift (> 2.0%) even in default mode", () => {
    const { summary, sankey } = makeValidBudget();
    // 5% drift on revenue tree and 4% drift on summary vs sankey
    sankey.revenue_data.children![0].amount = 44.75;
    summary.totalProvincialSpending = 96;

    const report = validateJurisdictionBudget(
      "provincial/test/2025",
      "data/provincial/test/2025",
      summary,
      sankey,
    );
    expect(report.ok).toBe(false);
    expect(
      report.checks.find((c) => c.code === "revenue_tree_reconciles")?.severity,
    ).toBe("error");
    expect(
      report.checks.find((c) => c.code === "summary_matches_sankey_spending")
        ?.severity,
    ).toBe("error");
  });

  it("warns on stringified totalProvincialSpending in default mode and errors in strict mode", () => {
    const { summary, sankey } = makeValidBudget();
    summary.totalProvincialSpending = "100";

    const defaultReport = validateJurisdictionBudget(
      "provincial/test/2025",
      "data/provincial/test/2025",
      summary,
      sankey,
    );
    expect(defaultReport.ok).toBe(true);
    expect(
      defaultReport.checks.find((c) => c.code === "typed_numeric_totals")
        ?.severity,
    ).toBe("warn");

    const strictReport = validateJurisdictionBudget(
      "provincial/test/2025",
      "data/provincial/test/2025",
      summary,
      sankey,
      { strict: true },
    );
    expect(strictReport.ok).toBe(false);
    expect(
      strictReport.checks.find((c) => c.code === "typed_numeric_totals")
        ?.severity,
    ).toBe("error");
  });

  it("flags NaN, Infinity, and unlabeled leaf nodes as errors", () => {
    const { summary, sankey } = makeValidBudget();
    sankey.spending_data.children![1].amount = Number.NaN;
    sankey.revenue_data.children!.push({ name: "   ", amount: 0 });

    const report = validateJurisdictionBudget(
      "provincial/test/2025",
      "data/provincial/test/2025",
      summary,
      sankey,
    );
    expect(report.ok).toBe(false);
    const leafCheck = report.checks.find((c) => c.code === "leaf_nodes_valid");
    expect(leafCheck?.severity).toBe("error");
    expect(leafCheck?.message).toContain("2 invalid leaf node");
  });

  it("flags missing or non-http(s) source URL and missing required metadata", () => {
    const { summary, sankey } = makeValidBudget();
    summary.name = "";
    summary.source = "ftp://invalid.example.com/file";
    summary.sources = undefined;

    const report = validateJurisdictionBudget(
      "provincial/test/2025",
      "data/provincial/test/2025",
      summary,
      sankey,
    );
    expect(report.ok).toBe(false);
    expect(
      report.checks.find((c) => c.code === "metadata_required")?.severity,
    ).toBe("error");
    expect(
      report.checks.find((c) => c.code === "source_url_valid")?.severity,
    ).toBe("error");
  });

  it("accepts a valid URL in sources[0] when summary.source is omitted", () => {
    const { summary, sankey } = makeValidBudget();
    delete summary.source;
    summary.sources = [
      {
        label: "Official Public Accounts",
        url: "https://example.gov.ca/pa-2025.pdf",
      },
    ];

    const report = validateJurisdictionBudget(
      "provincial/test/2025",
      "data/provincial/test/2025",
      summary,
      sankey,
      { strict: true },
    );
    expect(report.ok).toBe(true);
    expect(
      report.checks.find((c) => c.code === "source_url_valid")?.severity,
    ).toBe("pass");
  });

  it("flags non-positive totals and inconsistent sankey.total", () => {
    const { summary, sankey } = makeValidBudget();
    sankey.total = -5;
    const warnReport = validateJurisdictionBudget(
      "provincial/test/2025",
      "data/provincial/test/2025",
      summary,
      sankey,
    );
    expect(
      warnReport.checks.find((c) => c.code === "sankey_total_consistent")
        ?.severity,
    ).toBe("warn");

    sankey.spending = 0;
    const errReport = validateJurisdictionBudget(
      "provincial/test/2025",
      "data/provincial/test/2025",
      summary,
      sankey,
    );
    expect(errReport.ok).toBe(false);
    expect(
      errReport.checks.find((c) => c.code === "totals_positive")?.severity,
    ).toBe("error");
  });
});
