export const MAIN_INDEX_NAME = "records";

export type SortOptionValue = "relevance" | "amount_desc" | "amount_asc";

export interface SortOption {
  value: SortOptionValue;
  label: string;
  indexName: string;
}

export const SORT_OPTIONS: readonly SortOption[] = [
  {
    value: "relevance",
    label: "Relevance",
    indexName: MAIN_INDEX_NAME,
  },
  {
    value: "amount_desc",
    label: "Amount (High to Low)",
    indexName: `${MAIN_INDEX_NAME}/sort/amount:desc`,
  },
  {
    value: "amount_asc",
    label: "Amount (Low to High)",
    indexName: `${MAIN_INDEX_NAME}/sort/amount:asc`,
  },
] as const;

export const SORT_BY_WIDGET_ITEMS: Array<{ label: string; value: string }> =
  SORT_OPTIONS.map((option) => ({
    label: option.label,
    value: option.indexName,
  }));

const LEGACY_OR_SHORTHAND_TO_OPTION: Record<string, SortOptionValue> = {
  relevance: "relevance",
  [MAIN_INDEX_NAME]: "relevance",
  amount_desc: "amount_desc",
  "amount:desc": "amount_desc",
  [`${MAIN_INDEX_NAME}/sort/amount:desc`]: "amount_desc",
  amount_asc: "amount_asc",
  "amount:asc": "amount_asc",
  [`${MAIN_INDEX_NAME}/sort/amount:asc`]: "amount_asc",
};

export function sortOptionToIndexName(value: string): string {
  const match = SORT_OPTIONS.find((option) => option.value === value);
  return match ? match.indexName : MAIN_INDEX_NAME;
}

export function indexNameToSortOption(raw?: string | null): SortOptionValue {
  if (!raw) {
    return "relevance";
  }
  const normalized = raw.trim();
  return LEGACY_OR_SHORTHAND_TO_OPTION[normalized] ?? "relevance";
}

/**
 * Normalizes any InstantSearch sort index name or legacy `sort_by` param into
 * a canonical InstantSearch `sortBy` value, returning `undefined` for default
 * relevance so default state does not pollute URLs.
 */
export function normalizeInstantSearchSortBy(
  raw?: string | null,
): string | undefined {
  const option = indexNameToSortOption(raw);
  if (option === "relevance") {
    return undefined;
  }
  return sortOptionToIndexName(option);
}

/**
 * Resolves the Typesense InstantSearch adapter indexName for direct client
 * requests (such as paginated CSV downloads). The adapter parses `sort_by`
 * exclusively from `indexName` (`<collection>/sort/<field>:<dir>`).
 */
export function resolveDownloadIndexName(sortBy?: string | null): string {
  return normalizeInstantSearchSortBy(sortBy) ?? MAIN_INDEX_NAME;
}

export interface SortableIndexUiState {
  sortBy?: string;
  page?: number;
  [key: string]: unknown;
}

export function applySortToIndexUiState<T extends SortableIndexUiState>(
  prevUiState: T,
  sortValue: string,
): T {
  const nextSortBy = normalizeInstantSearchSortBy(sortValue);
  const nextState: Record<string, unknown> = { ...prevUiState };

  if (nextSortBy) {
    nextState.sortBy = nextSortBy;
  } else {
    delete nextState.sortBy;
  }

  // Reset pagination to the first page whenever sort order changes.
  delete nextState.page;

  return nextState as T;
}

type UnknownRecord = Record<string, unknown>;

function isPlainRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stripTransientIndexState(
  indexState: unknown,
): UnknownRecord | undefined {
  if (!isPlainRecord(indexState)) {
    return undefined;
  }

  const cleaned: UnknownRecord = {};
  for (const [key, value] of Object.entries(indexState)) {
    if (key === "configure" || value === undefined) {
      continue;
    }
    if (key === "sortBy") {
      const normalizedSort =
        typeof value === "string"
          ? normalizeInstantSearchSortBy(value)
          : undefined;
      if (normalizedSort) {
        cleaned.sortBy = normalizedSort;
      }
      continue;
    }
    if (key === "page") {
      const pageNum = typeof value === "string" ? Number(value) : value;
      if (
        typeof pageNum === "number" &&
        Number.isInteger(pageNum) &&
        pageNum > 1
      ) {
        cleaned.page = pageNum;
      }
      continue;
    }
    cleaned[key] = value;
  }

  return Object.keys(cleaned).length > 0 ? cleaned : undefined;
}

/**
 * Creates an InstantSearch `stateMapping` that keeps URL sync entirely within
 * InstantSearch's routing lifecycle (no racy router.push / setTimeout) while
 * staying backwards-compatible with legacy `?sort_by=amount_desc|amount_asc` links.
 */
export function createSearchStateMapping<
  TUiState extends Record<string, UnknownRecord>,
>(indexName = MAIN_INDEX_NAME) {
  return {
    stateToRoute(uiState: TUiState): TUiState {
      const routeState: UnknownRecord = {};
      for (const [key, indexState] of Object.entries(uiState)) {
        const cleaned = stripTransientIndexState(indexState);
        if (cleaned) {
          routeState[key] = cleaned;
        }
      }
      return routeState as TUiState;
    },

    routeToState(routeState: TUiState): TUiState {
      if (!isPlainRecord(routeState)) {
        return {} as TUiState;
      }

      const uiState: UnknownRecord = {};
      for (const [key, value] of Object.entries(routeState)) {
        if (key === "sort_by") {
          continue;
        }
        const cleaned = stripTransientIndexState(value);
        if (cleaned) {
          uiState[key] = cleaned;
        }
      }

      const legacySortParam =
        typeof routeState.sort_by === "string" ? routeState.sort_by : undefined;
      const normalizedLegacySort =
        normalizeInstantSearchSortBy(legacySortParam);

      if (normalizedLegacySort) {
        const currentIndexState = isPlainRecord(uiState[indexName])
          ? (uiState[indexName] as UnknownRecord)
          : {};
        if (!currentIndexState.sortBy) {
          uiState[indexName] = {
            ...currentIndexState,
            sortBy: normalizedLegacySort,
          };
        }
      }

      return uiState as TUiState;
    },
  };
}
