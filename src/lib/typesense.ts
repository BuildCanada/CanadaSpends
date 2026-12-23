export interface FederalSpendingRecord {
  id: string;
  key?: string;
  recipient: string;
  recipient_type?: string;
  payer: string;
  program: string;
  description: string;
  amount: number;
  award_type: string;
  fiscal_year: string;
  province?: string;
  city?: string;
  country?: string;
  type: string;
  is_aggregated?: boolean;
  source_url?: string;
  timestamp?: string;
}

export interface TypesenseSearchParams {
  q?: string;
  queryBy?: string;
  filterBy?: string;
  sortBy?: string;
  facetBy?: string;
  maxFacetValues?: number;
  perPage?: number;
  page?: number;
}

export interface TypesenseFacetBucket {
  value: string;
  count: number;
}

export interface TypesenseSearchResult {
  found: number;
  page: number;
  perPage: number;
  searchTimeMs: number;
  hits: FederalSpendingRecord[];
  facets: Record<string, TypesenseFacetBucket[]>;
}

const TYPESENSE_HOST =
  process.env.TYPESENSE_HOST || "https://search.canadasbuilding.com";
const TYPESENSE_API_KEY =
  process.env.TYPESENSE_SEARCH_KEY || "YpZamILESYThUVYZZ87dIBuJorHtRPfa";
const COLLECTION = "records";

export function escapeTypesenseFilterValue(value: string): string {
  return `\`${value.replace(/`/g, "")}\``;
}

export async function searchFederalRecords(
  params: TypesenseSearchParams = {},
): Promise<TypesenseSearchResult> {
  const url = new URL(
    `${TYPESENSE_HOST}/collections/${COLLECTION}/documents/search`,
  );
  url.searchParams.set("q", params.q?.trim() || "*");
  url.searchParams.set(
    "query_by",
    params.queryBy || "recipient,program,description",
  );
  url.searchParams.set("query_by_weights", "4,2,1");
  url.searchParams.set(
    "per_page",
    String(Math.min(Math.max(params.perPage ?? 20, 0), 100)),
  );
  url.searchParams.set("page", String(Math.max(params.page ?? 1, 1)));

  if (params.filterBy) {
    url.searchParams.set("filter_by", params.filterBy);
  }
  if (params.sortBy) {
    url.searchParams.set("sort_by", params.sortBy);
  }
  if (params.facetBy) {
    url.searchParams.set("facet_by", params.facetBy);
    url.searchParams.set(
      "max_facet_values",
      String(params.maxFacetValues ?? 25),
    );
  }

  const response = await fetch(url.toString(), {
    headers: {
      "X-TYPESENSE-API-KEY": TYPESENSE_API_KEY,
    },
    signal: AbortSignal.timeout(8000),
    next: { revalidate: 300 },
  });

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(
      `Typesense search failed (${response.status}): ${body.slice(0, 200)}`,
    );
  }

  const json = (await response.json()) as {
    found?: number;
    page?: number;
    search_time_ms?: number;
    hits?: Array<{ document: FederalSpendingRecord }>;
    facet_counts?: Array<{
      field_name: string;
      counts: Array<{ value: string; count: number }>;
    }>;
  };

  const facets: Record<string, TypesenseFacetBucket[]> = {};
  for (const fc of json.facet_counts ?? []) {
    facets[fc.field_name] = fc.counts.map((c) => ({
      value: c.value,
      count: c.count,
    }));
  }

  return {
    found: json.found ?? 0,
    page: json.page ?? params.page ?? 1,
    perPage: params.perPage ?? 20,
    searchTimeMs: json.search_time_ms ?? 0,
    hits: (json.hits ?? []).map((h) => h.document),
    facets,
  };
}

export async function getFederalRecordById(
  id: string,
): Promise<FederalSpendingRecord | null> {
  const safeId = encodeURIComponent(id.trim());
  const response = await fetch(
    `${TYPESENSE_HOST}/collections/${COLLECTION}/documents/${safeId}`,
    {
      headers: {
        "X-TYPESENSE-API-KEY": TYPESENSE_API_KEY,
      },
      signal: AbortSignal.timeout(8000),
      next: { revalidate: 3600 },
    },
  );
  if (response.status === 404) return null;
  if (!response.ok) {
    throw new Error(`Typesense record lookup failed (${response.status})`);
  }
  return (await response.json()) as FederalSpendingRecord;
}
