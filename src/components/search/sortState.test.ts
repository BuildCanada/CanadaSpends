import { describe, it, expect } from "vitest";
import {
  MAIN_INDEX_NAME,
  applySortToIndexUiState,
  createSearchStateMapping,
  indexNameToSortOption,
  normalizeInstantSearchSortBy,
  resolveDownloadIndexName,
  sortOptionToIndexName,
} from "./sortState";

describe("sort option conversions", () => {
  it("maps select values to canonical Typesense InstantSearch index names", () => {
    expect(sortOptionToIndexName("relevance")).toBe(MAIN_INDEX_NAME);
    expect(sortOptionToIndexName("amount_desc")).toBe(
      "records/sort/amount:desc",
    );
    expect(sortOptionToIndexName("amount_asc")).toBe("records/sort/amount:asc");
    expect(sortOptionToIndexName("unknown")).toBe(MAIN_INDEX_NAME);
  });

  it("maps canonical, shorthand, and legacy sort strings back to select options", () => {
    expect(indexNameToSortOption(undefined)).toBe("relevance");
    expect(indexNameToSortOption("records")).toBe("relevance");
    expect(indexNameToSortOption("records/sort/amount:desc")).toBe(
      "amount_desc",
    );
    expect(indexNameToSortOption("amount_desc")).toBe("amount_desc");
    expect(indexNameToSortOption("amount:desc")).toBe("amount_desc");
    expect(indexNameToSortOption("records/sort/amount:asc")).toBe("amount_asc");
    expect(indexNameToSortOption("amount_asc")).toBe("amount_asc");
    expect(indexNameToSortOption("invalid")).toBe("relevance");
  });

  it("normalizes default relevance to undefined and resolves download index names", () => {
    expect(normalizeInstantSearchSortBy("relevance")).toBeUndefined();
    expect(normalizeInstantSearchSortBy("records")).toBeUndefined();
    expect(normalizeInstantSearchSortBy("amount_desc")).toBe(
      "records/sort/amount:desc",
    );

    expect(resolveDownloadIndexName(undefined)).toBe("records");
    expect(resolveDownloadIndexName("records")).toBe("records");
    expect(resolveDownloadIndexName("records/sort/amount:desc")).toBe(
      "records/sort/amount:desc",
    );
    expect(resolveDownloadIndexName("amount_asc")).toBe(
      "records/sort/amount:asc",
    );
  });
});

describe("applySortToIndexUiState", () => {
  it("sets canonical sortBy and resets page when changing to non-default sort", () => {
    const prev = {
      query: "wine",
      page: 3,
      refinementList: { fiscal_year: ["2024-2025"] },
    };

    const next = applySortToIndexUiState(prev, "amount_desc");

    expect(next).toEqual({
      query: "wine",
      refinementList: { fiscal_year: ["2024-2025"] },
      sortBy: "records/sort/amount:desc",
    });
    expect(next.page).toBeUndefined();
    expect(prev.page).toBe(3);
  });

  it("removes sortBy and resets page when returning to relevance", () => {
    const prev = {
      query: "wine",
      page: 2,
      sortBy: "records/sort/amount:asc",
    };

    const next = applySortToIndexUiState(prev, "relevance");

    expect(next).toEqual({ query: "wine" });
    expect("sortBy" in next).toBe(false);
    expect("page" in next).toBe(false);
  });
});

describe("createSearchStateMapping", () => {
  const mapping = createSearchStateMapping(MAIN_INDEX_NAME);

  it("strips configure, default sortBy, and page <= 1 in stateToRoute", () => {
    const route = mapping.stateToRoute({
      records: {
        query: "consulting",
        sortBy: "records",
        page: 1,
        configure: { hitsPerPage: 25 },
        refinementList: { payer: ["Health Canada"] },
      },
    });

    expect(route).toEqual({
      records: {
        query: "consulting",
        refinementList: { payer: ["Health Canada"] },
      },
    });
  });

  it("preserves non-default sortBy and page > 1 across stateToRoute / routeToState round-trip", () => {
    const uiState = {
      records: {
        query: "consulting",
        sortBy: "records/sort/amount:desc",
        page: 3,
        refinementList: { fiscal_year: ["2024-2025"] },
      },
    };

    const route = mapping.stateToRoute(uiState);
    expect(route).toEqual(uiState);
    expect(mapping.routeToState(route)).toEqual(uiState);
  });

  it("reads legacy ?sort_by=amount_desc URLs into records.sortBy without leaking sort_by", () => {
    const parsedRoute = {
      records: { query: "consulting" },
      sort_by: "amount_desc",
    } as unknown as Record<string, Record<string, unknown>>;

    const state = mapping.routeToState(parsedRoute);

    expect(state).toEqual({
      records: {
        query: "consulting",
        sortBy: "records/sort/amount:desc",
      },
    });
    expect("sort_by" in state).toBe(false);
  });

  it("prefers canonical records.sortBy over legacy sort_by and drops invalid sort values", () => {
    const conflictRoute = {
      records: {
        query: "wine",
        sortBy: "records/sort/amount:asc",
      },
      sort_by: "amount_desc",
    } as unknown as Record<string, Record<string, unknown>>;

    expect(mapping.routeToState(conflictRoute)).toEqual({
      records: {
        query: "wine",
        sortBy: "records/sort/amount:asc",
      },
    });

    const invalidSortRoute = {
      records: {
        query: "wine",
        sortBy: "records/sort/nonexistent:desc",
      },
    };

    expect(mapping.routeToState(invalidSortRoute)).toEqual({
      records: {
        query: "wine",
      },
    });
  });
});
