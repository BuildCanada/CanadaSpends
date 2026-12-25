import { describe, it, expect } from "vitest";
import {
  buildFacetPills,
  computeSearchInsights,
  extractFacetCounts,
  formatCompactCurrency,
  formatSignedCurrency,
  hasActiveFilters,
  hasActiveSearch,
  sumVisibleSpend,
  toggleRefinementInUiState,
  type RefinementUiState,
  type SearchResultsLike,
} from "./insights";

describe("sumVisibleSpend", () => {
  it("sums finite amounts accurately without floating-point drift", () => {
    const result = sumVisibleSpend([
      { amount: 0.1 },
      { amount: 0.2 },
      { amount: 12500.5 },
    ]);

    expect(result.total).toBe(12500.8);
    expect(result.validCount).toBe(3);
  });

  it("handles negative contract amendments and normalizes -0 to 0", () => {
    expect(sumVisibleSpend([{ amount: 1000 }, { amount: -2500 }])).toEqual({
      total: -1500,
      validCount: 2,
    });
    expect(sumVisibleSpend([{ amount: -0 }]).total).toBe(0);
    expect(Object.is(sumVisibleSpend([{ amount: -0 }]).total, -0)).toBe(false);
  });

  it("ignores null, undefined, NaN, and Infinity amounts while accepting numeric strings", () => {
    const result = sumVisibleSpend([
      { amount: 500 },
      { amount: undefined },
      { amount: Number.NaN },
      { amount: Number.POSITIVE_INFINITY },
      { amount: "250.25" as unknown as number },
      { amount: "not-a-number" as unknown as number },
    ]);

    expect(result).toEqual({ total: 750.25, validCount: 2 });
  });

  it("returns zero for empty or undefined hit lists", () => {
    expect(sumVisibleSpend(undefined)).toEqual({ total: 0, validCount: 0 });
    expect(sumVisibleSpend([])).toEqual({ total: 0, validCount: 0 });
  });
});

describe("extractFacetCounts", () => {
  it("reads counts from disjunctiveFacets first, falling back to facets", () => {
    const results: SearchResultsLike = {
      disjunctiveFacets: [
        {
          name: "payer",
          data: { "Health Canada": 12, "National Defence": 34 },
        },
      ],
      facets: [
        { name: "payer", data: { "Health Canada": 99 } },
        { name: "fiscal_year", data: { "2024-2025": 10 } },
      ],
    };

    expect(extractFacetCounts(results, "payer")).toEqual({
      "Health Canada": 12,
      "National Defence": 34,
    });
    expect(extractFacetCounts(results, "fiscal_year")).toEqual({
      "2024-2025": 10,
    });
    expect(extractFacetCounts(results, "recipient")).toEqual({});
    expect(extractFacetCounts(undefined, "payer")).toEqual({});
  });
});

describe("buildFacetPills", () => {
  it("sorts departments by count descending with alphabetical tie-breaking and respects limit", () => {
    const pills = buildFacetPills(
      {
        "Transport Canada": 15,
        "Health Canada": 40,
        "National Defence": 40,
        "Global Affairs": 10,
        "Finance Canada": 5,
        "Empty Dept": 0,
        "   ": 20,
      },
      ["Finance Canada"],
      "payer",
      { limit: 3, sortMode: "count_desc" },
    );

    expect(pills).toEqual([
      {
        attribute: "payer",
        value: "Health Canada",
        count: 40,
        isRefined: false,
      },
      {
        attribute: "payer",
        value: "National Defence",
        count: 40,
        isRefined: false,
      },
      {
        attribute: "payer",
        value: "Transport Canada",
        count: 15,
        isRefined: false,
      },
      // Active refinement outside top-3 is still kept so the user can toggle it off.
      {
        attribute: "payer",
        value: "Finance Canada",
        count: 5,
        isRefined: true,
      },
    ]);
  });

  it("retains active refinements even when their count drops to zero or disappears from facets", () => {
    const pills = buildFacetPills(
      { "Health Canada": 10 },
      ["Missing Dept"],
      "payer",
      { limit: 5, sortMode: "count_desc" },
    );

    expect(pills).toContainEqual({
      attribute: "payer",
      value: "Missing Dept",
      count: 0,
      isRefined: true,
    });
  });

  it("sorts fiscal years newest-first when sortMode is label_desc", () => {
    const pills = buildFacetPills(
      {
        "2020-2021": 50,
        "2024-2025": 12,
        "2022-2023": 30,
        "2023-2024": 45,
      },
      ["2023-2024"],
      "fiscal_year",
      { limit: 6, sortMode: "label_desc" },
    );

    expect(pills.map((p) => p.value)).toEqual([
      "2024-2025",
      "2023-2024",
      "2022-2023",
      "2020-2021",
    ]);
    expect(pills[1].isRefined).toBe(true);
  });
});

describe("computeSearchInsights", () => {
  it("aggregates matching count, visible spend, partial-page status, and top facet pills", () => {
    const results: SearchResultsLike = {
      nbHits: 120,
      page: 1,
      hits: [{ amount: 1_500_000 }, { amount: 500_000 }, { amount: 250_000 }],
      disjunctiveFacets: [
        {
          name: "payer",
          data: { "National Defence": 70, "Health Canada": 50 },
        },
        {
          name: "recipient",
          data: { "ACME CORP": 42, "NORTHERN CONSULTING": 18 },
        },
        {
          name: "fiscal_year",
          data: { "2024-2025": 60, "2023-2024": 60 },
        },
      ],
    };

    const summary = computeSearchInsights(results, {
      payer: ["National Defence"],
    });

    expect(summary.matchingRecords).toBe(120);
    expect(summary.visibleCount).toBe(3);
    expect(summary.visibleSpendTotal).toBe(2_250_000);
    expect(summary.isPartialPage).toBe(true);
    expect(summary.pageNumber).toBe(2);
    expect(summary.topDepartments[0]).toEqual({
      attribute: "payer",
      value: "National Defence",
      count: 70,
      isRefined: true,
    });
    expect(summary.topRecipients[0].value).toBe("ACME CORP");
    expect(summary.fiscalYears.map((f) => f.value)).toEqual([
      "2024-2025",
      "2023-2024",
    ]);
  });

  it("marks single-page results as non-partial", () => {
    const summary = computeSearchInsights({
      nbHits: 2,
      page: 0,
      hits: [{ amount: 1000 }, { amount: 2500 }],
    });

    expect(summary.isPartialPage).toBe(false);
    expect(summary.visibleSpendTotal).toBe(3500);
    expect(summary.pageNumber).toBe(1);
  });
});

describe("hasActiveFilters & hasActiveSearch", () => {
  it("ignores whitespace-only queries when no filters are active", () => {
    expect(hasActiveSearch({ query: "   " })).toBe(false);
    expect(hasActiveSearch({ query: "consulting" })).toBe(true);
    expect(hasActiveFilters({ refinementList: { payer: [] } })).toBe(false);
    expect(
      hasActiveSearch({ refinementList: { payer: ["Health Canada"] } }),
    ).toBe(true);
  });
});

describe("toggleRefinementInUiState", () => {
  it("adds, appends, and removes refinements immutably while resetting page", () => {
    const initial: RefinementUiState = {
      query: "consulting",
      page: 4,
      sortBy: "records/sort/amount:desc",
    };

    const afterAdd = toggleRefinementInUiState(
      initial,
      "payer",
      "Health Canada",
    );
    expect(afterAdd).toEqual({
      query: "consulting",
      sortBy: "records/sort/amount:desc",
      refinementList: { payer: ["Health Canada"] },
    });
    expect(afterAdd.page).toBeUndefined();
    expect(initial.page).toBe(4);

    const afterSecond = toggleRefinementInUiState(
      afterAdd,
      "payer",
      "National Defence",
    );
    expect(afterSecond.refinementList).toEqual({
      payer: ["Health Canada", "National Defence"],
    });

    const afterRemoveOne = toggleRefinementInUiState(
      afterSecond,
      "payer",
      "Health Canada",
    );
    expect(afterRemoveOne.refinementList).toEqual({
      payer: ["National Defence"],
    });

    const afterRemoveLast = toggleRefinementInUiState(
      afterRemoveOne,
      "payer",
      "National Defence",
    );
    expect(afterRemoveLast.refinementList).toBeUndefined();
    expect(afterRemoveLast.query).toBe("consulting");
  });
});

describe("currency formatting helpers", () => {
  it("formats signed currency with minus sign before the dollar symbol", () => {
    expect(formatSignedCurrency(12345.6)).toBe("$12,345.60");
    expect(formatSignedCurrency(-5000)).toBe("-$5,000.00");
    expect(formatSignedCurrency(0)).toBe("$0.00");
    expect(formatSignedCurrency(-0)).toBe("$0.00");
    expect(formatSignedCurrency(null)).toBe("—");
    expect(formatSignedCurrency(undefined)).toBe("—");
    expect(formatSignedCurrency(Number.NaN)).toBe("—");
  });

  it("formats compact currency cleanly across scales", () => {
    expect(formatCompactCurrency(1_420_000_000)).toBe("$1.42B");
    expect(formatCompactCurrency(48_300_000)).toBe("$48.3M");
    expect(formatCompactCurrency(250_000_000)).toBe("$250M");
    expect(formatCompactCurrency(312_450)).toBe("$312,450");
    expect(formatCompactCurrency(450)).toBe("$450");
    expect(formatCompactCurrency(450.25)).toBe("$450.25");
    expect(formatCompactCurrency(-1_250_000)).toBe("-$1.25M");
    expect(formatCompactCurrency(-0)).toBe("$0");
  });
});
