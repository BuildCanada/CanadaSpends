import type { SearchResult } from "@/types/search";

export type InsightFacetAttribute = "payer" | "recipient" | "fiscal_year";

export interface FacetPill {
  attribute: InsightFacetAttribute;
  value: string;
  count: number;
  isRefined: boolean;
}

export interface SearchFacetBucket {
  name: string;
  data?: Record<string, number>;
}

export interface SearchResultsLike {
  hits?: ReadonlyArray<Partial<SearchResult>>;
  nbHits?: number;
  page?: number;
  hitsPerPage?: number;
  disjunctiveFacets?: ReadonlyArray<SearchFacetBucket>;
  facets?: ReadonlyArray<SearchFacetBucket>;
}

export interface RefinementUiState {
  query?: string;
  refinementList?: Record<string, string[]>;
  range?: Record<string, unknown>;
  toggle?: Record<string, unknown>;
  page?: number;
  [key: string]: unknown;
}

export interface SearchInsightsSummary {
  matchingRecords: number;
  visibleCount: number;
  visibleSpendTotal: number;
  visibleValidAmountCount: number;
  isPartialPage: boolean;
  pageNumber: number;
  topDepartments: FacetPill[];
  topRecipients: FacetPill[];
  fiscalYears: FacetPill[];
}

function parseFiniteAmount(raw: unknown): number | null {
  if (typeof raw === "number") {
    return Number.isFinite(raw) ? raw : null;
  }
  if (typeof raw === "string" && raw.trim() !== "") {
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function sumVisibleSpend(
  hits: ReadonlyArray<Partial<SearchResult>> | undefined,
): { total: number; validCount: number } {
  if (!hits || hits.length === 0) {
    return { total: 0, validCount: 0 };
  }

  let rawSum = 0;
  let validCount = 0;

  for (const hit of hits) {
    const amount = parseFiniteAmount(hit?.amount);
    if (amount !== null) {
      rawSum += amount;
      validCount += 1;
    }
  }

  // Round to the nearest cent to eliminate floating-point drift (e.g. 0.1 + 0.2).
  const rounded = Math.round(rawSum * 100) / 100;
  return {
    total: Object.is(rounded, -0) ? 0 : rounded,
    validCount,
  };
}

export function extractFacetCounts(
  results: SearchResultsLike | undefined,
  attribute: InsightFacetAttribute,
): Record<string, number> {
  if (!results) {
    return {};
  }

  const disjunctiveMatch = results.disjunctiveFacets?.find(
    (bucket) => bucket.name === attribute,
  );
  if (disjunctiveMatch?.data) {
    return disjunctiveMatch.data;
  }

  const conjunctiveMatch = results.facets?.find(
    (bucket) => bucket.name === attribute,
  );
  if (conjunctiveMatch?.data) {
    return conjunctiveMatch.data;
  }

  return {};
}

export function buildFacetPills(
  counts: Record<string, number>,
  refinedValues: ReadonlyArray<string>,
  attribute: InsightFacetAttribute,
  options: {
    limit: number;
    sortMode: "count_desc" | "label_desc";
  },
): FacetPill[] {
  const refinedSet = new Set(refinedValues);
  const merged = new Map<string, number>();

  for (const [rawValue, rawCount] of Object.entries(counts)) {
    const value = rawValue;
    if (!value.trim()) {
      continue;
    }
    const count =
      typeof rawCount === "number" && Number.isFinite(rawCount) && rawCount > 0
        ? rawCount
        : 0;
    if (count > 0 || refinedSet.has(value)) {
      merged.set(value, count);
    }
  }

  for (const refined of refinedValues) {
    if (refined.trim() && !merged.has(refined)) {
      merged.set(refined, 0);
    }
  }

  const allPills: FacetPill[] = Array.from(merged.entries()).map(
    ([value, count]) => ({
      attribute,
      value,
      count,
      isRefined: refinedSet.has(value),
    }),
  );

  allPills.sort((a, b) => {
    if (options.sortMode === "label_desc") {
      return b.value.localeCompare(a.value, "en-CA", { numeric: true });
    }
    if (b.count !== a.count) {
      return b.count - a.count;
    }
    return a.value.localeCompare(b.value, "en-CA");
  });

  if (allPills.length <= options.limit) {
    return allPills;
  }

  const selected = allPills.slice(0, options.limit);
  const selectedValues = new Set(selected.map((pill) => pill.value));
  const extraRefined = allPills.filter(
    (pill) => pill.isRefined && !selectedValues.has(pill.value),
  );

  return extraRefined.length > 0 ? [...selected, ...extraRefined] : selected;
}

export function computeSearchInsights(
  results: SearchResultsLike | undefined,
  refinementList?: Record<string, string[]>,
): SearchInsightsSummary {
  const matchingRecords =
    typeof results?.nbHits === "number" &&
    Number.isFinite(results.nbHits) &&
    results.nbHits > 0
      ? results.nbHits
      : 0;

  const visibleCount = results?.hits?.length ?? 0;
  const { total: visibleSpendTotal, validCount: visibleValidAmountCount } =
    sumVisibleSpend(results?.hits);

  const pageIndex =
    typeof results?.page === "number" &&
    Number.isInteger(results.page) &&
    results.page >= 0
      ? results.page
      : 0;

  const topDepartments = buildFacetPills(
    extractFacetCounts(results, "payer"),
    refinementList?.payer ?? [],
    "payer",
    { limit: 5, sortMode: "count_desc" },
  );

  const topRecipients = buildFacetPills(
    extractFacetCounts(results, "recipient"),
    refinementList?.recipient ?? [],
    "recipient",
    { limit: 5, sortMode: "count_desc" },
  );

  const fiscalYears = buildFacetPills(
    extractFacetCounts(results, "fiscal_year"),
    refinementList?.fiscal_year ?? [],
    "fiscal_year",
    { limit: 6, sortMode: "label_desc" },
  );

  return {
    matchingRecords,
    visibleCount,
    visibleSpendTotal,
    visibleValidAmountCount,
    isPartialPage: matchingRecords > visibleCount,
    pageNumber: pageIndex + 1,
    topDepartments,
    topRecipients,
    fiscalYears,
  };
}

export function hasActiveFilters(
  indexUiState: RefinementUiState | undefined,
): boolean {
  if (!indexUiState) {
    return false;
  }
  const refinements = indexUiState.refinementList ?? {};
  const range = indexUiState.range ?? {};
  const toggle = indexUiState.toggle ?? {};

  return (
    Object.values(refinements).some(
      (list) => Array.isArray(list) && list.length > 0,
    ) ||
    Object.keys(range).length > 0 ||
    Object.keys(toggle).length > 0
  );
}

export function hasActiveSearch(
  indexUiState: RefinementUiState | undefined,
): boolean {
  if (!indexUiState) {
    return false;
  }
  const hasQuery =
    typeof indexUiState.query === "string" &&
    indexUiState.query.trim().length > 0;
  return hasQuery || hasActiveFilters(indexUiState);
}

export function toggleRefinementInUiState<T extends RefinementUiState>(
  prevUiState: T,
  attribute: string,
  value: string,
): T {
  const prevRefinements = prevUiState.refinementList ?? {};
  const currentValues = prevRefinements[attribute] ?? [];
  const nextValues = currentValues.includes(value)
    ? currentValues.filter((item) => item !== value)
    : [...currentValues, value];

  const nextRefinementList: Record<string, string[]> = { ...prevRefinements };
  if (nextValues.length > 0) {
    nextRefinementList[attribute] = nextValues;
  } else {
    delete nextRefinementList[attribute];
  }

  const nextState: Record<string, unknown> = { ...prevUiState };
  if (Object.keys(nextRefinementList).length > 0) {
    nextState.refinementList = nextRefinementList;
  } else {
    delete nextState.refinementList;
  }

  // Return to the first page whenever refinements change.
  delete nextState.page;

  return nextState as T;
}

export function formatSignedCurrency(
  amount: number | null | undefined,
): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) {
    return "—";
  }

  const normalized = Object.is(amount, -0) ? 0 : amount;
  const sign = normalized < 0 ? "-" : "";
  const formatted = Math.abs(normalized).toLocaleString("en-CA", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  return `${sign}$${formatted}`;
}

function formatScaledUnit(absAmount: number, divisor: number, suffix: string) {
  const scaled = absAmount / divisor;
  const decimals = scaled >= 100 ? 0 : scaled >= 10 ? 1 : 2;
  const fixed = scaled
    .toFixed(decimals)
    .replace(/\.0+$/, "")
    .replace(/(\.\d*[1-9])0+$/, "$1");
  return `$${fixed}${suffix}`;
}

export function formatCompactCurrency(amount: number): string {
  if (!Number.isFinite(amount)) {
    return "—";
  }

  const normalized = Object.is(amount, -0) ? 0 : amount;
  const sign = normalized < 0 ? "-" : "";
  const abs = Math.abs(normalized);

  if (abs >= 1_000_000_000) {
    return `${sign}${formatScaledUnit(abs, 1_000_000_000, "B")}`;
  }

  if (abs >= 1_000_000) {
    return `${sign}${formatScaledUnit(abs, 1_000_000, "M")}`;
  }

  if (abs >= 1_000) {
    return `${sign}$${Math.round(abs).toLocaleString("en-CA")}`;
  }

  const hasCents = Math.round(abs * 100) % 100 !== 0;
  return `${sign}$${abs.toLocaleString("en-CA", {
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: hasCents ? 2 : 0,
  })}`;
}
