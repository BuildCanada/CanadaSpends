import { NextResponse } from "next/server";
import {
  detectMacroAnomalies,
  formatLeadsMarkdown,
  generateContentBriefs,
  type AnomalyCategory,
  type AnomalySeverity,
  type ContentLeadBrief,
  type SpendingAnomaly,
} from "@/lib/anomalies";
import {
  getJurisdictionByKey,
  getRawJurisdictionSankey,
  loadAllJurisdictions,
  toCsv,
} from "@/lib/budgets/loader";
import type {
  BudgetSankeyInput,
  BudgetSourceRef,
  JurisdictionLevel,
  NormalizedJurisdiction,
} from "@/lib/budgets/schema";
import { BASE_URL } from "@/lib/constants";
import {
  escapeTypesenseFilterValue,
  searchFederalRecords,
  type FederalSpendingRecord,
  type TypesenseFacetBucket,
} from "@/lib/typesense";

export const API_SOURCE = `Canada Spends (${BASE_URL})`;
export const PUBLIC_CACHE_CONTROL =
  "public, s-maxage=3600, stale-while-revalidate=86400";

export const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept",
};

export const VALID_LEVELS: readonly JurisdictionLevel[] = [
  "federal",
  "provincial",
  "municipal",
];

export const VALID_SEVERITIES: readonly AnomalySeverity[] = [
  "high",
  "medium",
  "low",
];

export const VALID_ANOMALY_CATEGORIES: readonly AnomalyCategory[] = [
  "yoy_department_surge",
  "yoy_total_spending_jump",
  "per_capita_peer_outlier",
  "debt_service_burden",
  "deficit_pressure",
  "property_tax_outlier",
  "data_reconciliation_drift",
  "granular_large_award",
  "granular_vendor_concentration",
];

export function jsonEnvelope<T extends Record<string, unknown>>(
  payload: T,
  count: number,
  options?: {
    status?: number;
    cacheControl?: string;
    extraHeaders?: Record<string, string>;
  },
): NextResponse {
  return NextResponse.json(
    {
      source: API_SOURCE,
      generatedAt: new Date().toISOString(),
      count,
      ...payload,
    },
    {
      status: options?.status ?? 200,
      headers: {
        ...CORS_HEADERS,
        "Cache-Control": options?.cacheControl ?? PUBLIC_CACHE_CONTROL,
        ...(options?.extraHeaders ?? {}),
      },
    },
  );
}

export function csvResponse(csv: string, filename: string): NextResponse {
  return new NextResponse(csv, {
    status: 200,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": PUBLIC_CACHE_CONTROL,
    },
  });
}

export function markdownResponse(
  markdown: string,
  filename: string,
): NextResponse {
  return new NextResponse(markdown, {
    status: 200,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "text/markdown; charset=utf-8",
      "Content-Disposition": `inline; filename="${filename}"`,
      "Cache-Control": PUBLIC_CACHE_CONTROL,
    },
  });
}

export function errorResponse(
  message: string,
  status = 400,
  details?: Record<string, unknown>,
): NextResponse {
  return NextResponse.json(
    {
      source: API_SOURCE,
      generatedAt: new Date().toISOString(),
      error: message,
      ...(details ? { details } : {}),
    },
    {
      status,
      headers: {
        ...CORS_HEADERS,
        "Cache-Control": "no-store",
      },
    },
  );
}

export function optionsResponse(
  methods = "GET, OPTIONS",
  allowedHeaders = "Content-Type, Accept",
): NextResponse {
  return new NextResponse(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": methods,
      "Access-Control-Allow-Headers": allowedHeaders,
      "Access-Control-Max-Age": "86400",
    },
  });
}

export function parseLevel(raw: string | null | undefined): {
  value?: JurisdictionLevel;
  error?: string;
} {
  if (!raw || !raw.trim()) return {};
  const normalized = raw.trim().toLowerCase();
  if ((VALID_LEVELS as readonly string[]).includes(normalized)) {
    return { value: normalized as JurisdictionLevel };
  }
  return {
    error: `Invalid level "${raw}". Expected one of: ${VALID_LEVELS.join(", ")}.`,
  };
}

export function parseSeverity(raw: string | null | undefined): {
  value?: AnomalySeverity;
  error?: string;
} {
  if (!raw || !raw.trim()) return {};
  const normalized = raw.trim().toLowerCase();
  if ((VALID_SEVERITIES as readonly string[]).includes(normalized)) {
    return { value: normalized as AnomalySeverity };
  }
  return {
    error: `Invalid severity "${raw}". Expected one of: ${VALID_SEVERITIES.join(", ")}.`,
  };
}

export function parseAnomalyCategory(raw: string | null | undefined): {
  value?: AnomalyCategory;
  error?: string;
} {
  if (!raw || !raw.trim()) return {};
  const normalized = raw.trim().toLowerCase();
  if ((VALID_ANOMALY_CATEGORIES as readonly string[]).includes(normalized)) {
    return { value: normalized as AnomalyCategory };
  }
  return {
    error: `Invalid category "${raw}". Expected one of: ${VALID_ANOMALY_CATEGORIES.join(", ")}.`,
  };
}

export function parseBooleanFlag(
  raw: string | null | undefined,
  defaultValue = false,
): boolean {
  if (raw === null || raw === undefined || raw.trim() === "") {
    return defaultValue;
  }
  const normalized = raw.trim().toLowerCase();
  if (normalized === "true" || normalized === "1" || normalized === "yes") {
    return true;
  }
  if (normalized === "false" || normalized === "0" || normalized === "no") {
    return false;
  }
  return defaultValue;
}

export function parsePositiveInt(
  raw: string | null | undefined,
  options: { defaultValue: number; min: number; max: number; name: string },
): { value?: number; error?: string } {
  if (raw === null || raw === undefined || raw.trim() === "") {
    return { value: options.defaultValue };
  }
  const parsed = Number(raw);
  if (
    !Number.isInteger(parsed) ||
    parsed < options.min ||
    parsed > options.max
  ) {
    return {
      error: `Invalid ${options.name} "${raw}". Expected an integer between ${options.min} and ${options.max}.`,
    };
  }
  return { value: parsed };
}

export function parseOptionalNumber(
  raw: string | null | undefined,
  name: string,
): { value?: number; error?: string } {
  if (raw === null || raw === undefined || raw.trim() === "") {
    return {};
  }
  const cleaned = raw.replace(/[$,\s]/g, "");
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return {
      error: `Invalid ${name} "${raw}". Expected a non-negative finite number.`,
    };
  }
  return { value: parsed };
}

export function parseFormat<T extends string>(
  raw: string | null | undefined,
  allowed: readonly T[],
  defaultFormat: T,
): { value?: T; error?: string } {
  if (!raw || !raw.trim()) return { value: defaultFormat };
  const normalized = raw.trim().toLowerCase();
  if ((allowed as readonly string[]).includes(normalized)) {
    return { value: normalized as T };
  }
  return {
    error: `Unsupported format "${raw}". Expected one of: ${allowed.join(", ")}.`,
  };
}

export function normalizeSlugParam(rawSlug: string): string {
  let decoded = rawSlug;
  try {
    decoded = decodeURIComponent(rawSlug);
  } catch {
    // Keep original string if malformed percent-encoding
  }
  return decoded.trim().toLowerCase().replace(/--/g, "/");
}

export function toFullWebUrl(webPath: string): string {
  if (/^https?:\/\//i.test(webPath)) return webPath;
  const clean = webPath.startsWith("/") ? webPath : `/${webPath}`;
  return `${BASE_URL}/en${clean}`;
}

export interface JurisdictionSummaryItem {
  id: string;
  level: JurisdictionLevel;
  province: string;
  slug: string;
  name: string;
  year: string;
  financialYear: string;
  revenueBillions: number;
  spendingBillions: number;
  summarySpendingBillions: number;
  surplusDeficitBillions: number;
  perCapitaSpendingCad: number | null;
  perCapitaRevenueCad: number | null;
  debtInterestBillions: number | null;
  debtInterestShareOfRevenuePct: number | null;
  netDebtBillions: number | null;
  totalDebtBillions: number | null;
  netDebtPerCapitaCad: number | null;
  propertyTaxRevenueBillions: number | null;
  propertyTaxPerCapitaCad: number | null;
  population: number | null;
  populationSource: "summary" | "statcan_2024" | null;
  totalEmployees: number | null;
  departmentCount: number;
  sourceUrl: string;
  sources: BudgetSourceRef[];
  webPath: string;
  webUrl: string;
}

export function serializeJurisdictionSummary(
  j: NormalizedJurisdiction,
): JurisdictionSummaryItem {
  return {
    id: j.id,
    level: j.level,
    province: j.province,
    slug: j.slug,
    name: j.name,
    year: j.year,
    financialYear: j.financialYear,
    revenueBillions: j.revenueBillions,
    spendingBillions: j.spendingBillions,
    summarySpendingBillions: j.summarySpendingBillions,
    surplusDeficitBillions: j.surplusDeficitBillions,
    perCapitaSpendingCad: j.perCapitaSpendingCad,
    perCapitaRevenueCad: j.perCapitaRevenueCad,
    debtInterestBillions: j.debtInterestBillions,
    debtInterestShareOfRevenuePct: j.debtInterestShareOfRevenuePct,
    netDebtBillions: j.netDebtBillions,
    totalDebtBillions: j.totalDebtBillions,
    netDebtPerCapitaCad: j.netDebtPerCapitaCad,
    propertyTaxRevenueBillions: j.propertyTaxRevenueBillions,
    propertyTaxPerCapitaCad: j.propertyTaxPerCapitaCad,
    population: j.population,
    populationSource: j.populationSource,
    totalEmployees: j.totalEmployees,
    departmentCount: j.departments.length,
    sourceUrl: j.sourceUrl,
    sources: j.sources,
    webPath: j.webPath,
    webUrl: toFullWebUrl(j.webPath),
  };
}

export function jurisdictionsToCsv(items: NormalizedJurisdiction[]): string {
  const columns = [
    "id",
    "level",
    "province",
    "slug",
    "name",
    "year",
    "financial_year",
    "revenue_billions",
    "spending_billions",
    "surplus_deficit_billions",
    "per_capita_spending_cad",
    "per_capita_revenue_cad",
    "debt_interest_billions",
    "debt_interest_share_of_revenue_pct",
    "net_debt_billions",
    "net_debt_per_capita_cad",
    "property_tax_revenue_billions",
    "property_tax_per_capita_cad",
    "population",
    "population_source",
    "total_employees",
    "source_url",
    "web_path",
    "web_url",
  ];
  const rows = items.map((j) => ({
    id: j.id,
    level: j.level,
    province: j.province,
    slug: j.slug,
    name: j.name,
    year: j.year,
    financial_year: j.financialYear,
    revenue_billions: j.revenueBillions,
    spending_billions: j.spendingBillions,
    surplus_deficit_billions: j.surplusDeficitBillions,
    per_capita_spending_cad: j.perCapitaSpendingCad,
    per_capita_revenue_cad: j.perCapitaRevenueCad,
    debt_interest_billions: j.debtInterestBillions,
    debt_interest_share_of_revenue_pct: j.debtInterestShareOfRevenuePct,
    net_debt_billions: j.netDebtBillions,
    net_debt_per_capita_cad: j.netDebtPerCapitaCad,
    property_tax_revenue_billions: j.propertyTaxRevenueBillions,
    property_tax_per_capita_cad: j.propertyTaxPerCapitaCad,
    population: j.population,
    population_source: j.populationSource,
    total_employees: j.totalEmployees,
    source_url: j.sourceUrl,
    web_path: j.webPath,
    web_url: toFullWebUrl(j.webPath),
  }));
  return toCsv(rows, columns);
}

export function jurisdictionDetailToCsv(j: NormalizedJurisdiction): string {
  const columns = [
    "jurisdiction_id",
    "jurisdiction_name",
    "level",
    "financial_year",
    "section",
    "category",
    "subcategory",
    "amount_billions",
    "share_of_total_pct",
    "source_url",
    "web_url",
  ];
  const webUrl = toFullWebUrl(j.webPath);
  const rows: Array<Record<string, unknown>> = [];

  for (const dept of j.departments) {
    if (dept.children && dept.children.length > 0) {
      for (const child of dept.children) {
        rows.push({
          jurisdiction_id: j.id,
          jurisdiction_name: j.name,
          level: j.level,
          financial_year: j.financialYear,
          section: "spending",
          category: dept.name,
          subcategory: child.name,
          amount_billions: child.amountBillions,
          share_of_total_pct: child.shareOfTotalPct,
          source_url: j.sourceUrl,
          web_url: webUrl,
        });
      }
    } else {
      rows.push({
        jurisdiction_id: j.id,
        jurisdiction_name: j.name,
        level: j.level,
        financial_year: j.financialYear,
        section: "spending",
        category: dept.name,
        subcategory: "",
        amount_billions: dept.amountBillions,
        share_of_total_pct: dept.shareOfTotalPct,
        source_url: j.sourceUrl,
        web_url: webUrl,
      });
    }
  }

  for (const rev of j.revenueStreams) {
    if (rev.children && rev.children.length > 0) {
      for (const child of rev.children) {
        rows.push({
          jurisdiction_id: j.id,
          jurisdiction_name: j.name,
          level: j.level,
          financial_year: j.financialYear,
          section: "revenue",
          category: rev.name,
          subcategory: child.name,
          amount_billions: child.amountBillions,
          share_of_total_pct: child.shareOfTotalPct,
          source_url: j.sourceUrl,
          web_url: webUrl,
        });
      }
    } else {
      rows.push({
        jurisdiction_id: j.id,
        jurisdiction_name: j.name,
        level: j.level,
        financial_year: j.financialYear,
        section: "revenue",
        category: rev.name,
        subcategory: "",
        amount_billions: rev.amountBillions,
        share_of_total_pct: rev.shareOfTotalPct,
        source_url: j.sourceUrl,
        web_url: webUrl,
      });
    }
  }

  return toCsv(rows, columns);
}

export function getJurisdictionSankeyWithFederalFallback(
  j: NormalizedJurisdiction,
): BudgetSankeyInput | null {
  if (j.level !== "federal") {
    const key = j.level === "municipal" ? `${j.province}/${j.slug}` : j.slug;
    return getRawJurisdictionSankey(j.level, key, j.year);
  }
  return {
    total: Math.max(j.spendingBillions, j.revenueBillions),
    spending: j.spendingBillions,
    revenue: j.revenueBillions,
    ...(j.population ? { population: j.population } : {}),
    spending_data: {
      name: "Spending",
      children: j.departments.map((d) => ({
        name: d.name,
        amount: d.amountBillions,
      })),
    },
    revenue_data: {
      name: "Revenue",
      children: j.revenueStreams.map((r) => ({
        name: r.name,
        amount: r.amountBillions,
      })),
    },
  };
}

export function getAvailableYearsForJurisdiction(
  j: NormalizedJurisdiction,
): string[] {
  return loadAllJurisdictions({ level: j.level })
    .filter((item) => item.province === j.province && item.slug === j.slug)
    .map((item) => item.year);
}

export function resolveJurisdictionById(
  rawId: string,
): NormalizedJurisdiction | null {
  const cleaned = rawId.trim().toLowerCase();
  if (!cleaned) return null;

  const all = loadAllJurisdictions();
  const exact = all.find((j) => j.id.toLowerCase() === cleaned);
  if (exact) return exact;

  const normalized = cleaned.replace(/--/g, "/");
  const exactNormalized = all.find((j) => j.id.toLowerCase() === normalized);
  if (exactNormalized) return exactNormalized;

  const parts = normalized.split("/").filter(Boolean);
  if (parts.length < 2) return null;
  const levelParsed = parseLevel(parts[0]);
  if (!levelParsed.value) return null;
  const level = levelParsed.value;

  if (level === "municipal") {
    // Supported forms:
    // municipal/{province}/{city}/{year}
    // municipal/{province}/{city}
    // municipal/{city}/{year}
    // municipal/{city}
    if (parts.length === 4) {
      return getJurisdictionByKey(
        "municipal",
        `${parts[1]}/${parts[2]}`,
        parts[3],
      );
    }
    if (parts.length === 3) {
      if (/^\d{4}$/.test(parts[2])) {
        return getJurisdictionByKey("municipal", parts[1], parts[2]);
      }
      return getJurisdictionByKey("municipal", `${parts[1]}/${parts[2]}`);
    }
    if (parts.length === 2) {
      return getJurisdictionByKey("municipal", parts[1]);
    }
    return null;
  }

  // federal or provincial: {level}/{slug} or {level}/{slug}/{year}
  return getJurisdictionByKey(level, parts[1], parts[2] ?? null);
}

export interface PeerMetricStats {
  count: number;
  average: number;
  median: number;
  min: number;
  max: number;
  minJurisdictionId: string;
  maxJurisdictionId: string;
}

export interface ComparisonMatrixItem {
  id: string;
  level: JurisdictionLevel;
  province: string;
  slug: string;
  name: string;
  year: string;
  financialYear: string;
  revenueBillions: number;
  spendingBillions: number;
  surplusDeficitBillions: number;
  surplusDeficitPctOfRevenue: number | null;
  population: number | null;
  populationSource: "summary" | "statcan_2024" | null;
  perCapitaSpendingCad: number | null;
  perCapitaRevenueCad: number | null;
  perCapitaSurplusDeficitCad: number | null;
  debtInterestBillions: number | null;
  debtInterestShareOfRevenuePct: number | null;
  netDebtBillions: number | null;
  netDebtPerCapitaCad: number | null;
  propertyTaxRevenueBillions: number | null;
  propertyTaxPerCapitaCad: number | null;
  topDepartment: {
    name: string;
    amountBillions: number;
    shareOfTotalPct: number;
  } | null;
  vsPeerAverage: {
    perCapitaSpendingDiffCad: number | null;
    perCapitaSpendingDiffPct: number | null;
    debtInterestShareDiffPct: number | null;
    propertyTaxPerCapitaDiffCad: number | null;
  };
  sourceUrl: string;
  webPath: string;
  webUrl: string;
}

export interface ComparisonResult {
  comparedIds: string[];
  unresolvedIds: string[];
  peerStats: {
    spendingBillions: PeerMetricStats | null;
    revenueBillions: PeerMetricStats | null;
    surplusDeficitBillions: PeerMetricStats | null;
    perCapitaSpendingCad: PeerMetricStats | null;
    perCapitaRevenueCad: PeerMetricStats | null;
    debtInterestShareOfRevenuePct: PeerMetricStats | null;
    netDebtPerCapitaCad: PeerMetricStats | null;
    propertyTaxPerCapitaCad: PeerMetricStats | null;
  };
  matrix: ComparisonMatrixItem[];
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function computePeerMetricStats(
  items: NormalizedJurisdiction[],
  getter: (j: NormalizedJurisdiction) => number | null,
  decimals: number,
): PeerMetricStats | null {
  const pairs: Array<{ id: string; value: number }> = [];
  for (const j of items) {
    const val = getter(j);
    if (typeof val === "number" && Number.isFinite(val)) {
      pairs.push({ id: j.id, value: val });
    }
  }
  if (pairs.length === 0) return null;

  pairs.sort((a, b) => a.value - b.value);
  const sum = pairs.reduce((acc, p) => acc + p.value, 0);
  const average = sum / pairs.length;
  const mid = Math.floor(pairs.length / 2);
  const median =
    pairs.length % 2 === 1
      ? pairs[mid].value
      : (pairs[mid - 1].value + pairs[mid].value) / 2;

  return {
    count: pairs.length,
    average: roundTo(average, decimals),
    median: roundTo(median, decimals),
    min: roundTo(pairs[0].value, decimals),
    max: roundTo(pairs[pairs.length - 1].value, decimals),
    minJurisdictionId: pairs[0].id,
    maxJurisdictionId: pairs[pairs.length - 1].id,
  };
}

export function buildComparisonMatrix(options: {
  ids?: string[];
  level?: JurisdictionLevel;
  province?: string;
  year?: string;
  latestOnly?: boolean;
}): ComparisonResult {
  const unresolvedIds: string[] = [];
  let selected: NormalizedJurisdiction[] = [];

  if (options.ids && options.ids.length > 0) {
    const seen = new Set<string>();
    for (const rawId of options.ids) {
      const resolved = resolveJurisdictionById(rawId);
      if (!resolved) {
        unresolvedIds.push(rawId);
        continue;
      }
      if (!seen.has(resolved.id)) {
        seen.add(resolved.id);
        selected.push(resolved);
      }
    }
  } else if (options.level) {
    const latestOnly =
      options.latestOnly !== undefined ? options.latestOnly : !options.year;
    selected = loadAllJurisdictions({
      level: options.level,
      province: options.province,
      year: options.year,
      latestOnly,
    });
  }

  const peerStats: ComparisonResult["peerStats"] = {
    spendingBillions: computePeerMetricStats(
      selected,
      (j) => j.spendingBillions,
      3,
    ),
    revenueBillions: computePeerMetricStats(
      selected,
      (j) => j.revenueBillions,
      3,
    ),
    surplusDeficitBillions: computePeerMetricStats(
      selected,
      (j) => j.surplusDeficitBillions,
      3,
    ),
    perCapitaSpendingCad: computePeerMetricStats(
      selected,
      (j) => j.perCapitaSpendingCad,
      0,
    ),
    perCapitaRevenueCad: computePeerMetricStats(
      selected,
      (j) => j.perCapitaRevenueCad,
      0,
    ),
    debtInterestShareOfRevenuePct: computePeerMetricStats(
      selected,
      (j) => j.debtInterestShareOfRevenuePct,
      2,
    ),
    netDebtPerCapitaCad: computePeerMetricStats(
      selected,
      (j) => j.netDebtPerCapitaCad,
      0,
    ),
    propertyTaxPerCapitaCad: computePeerMetricStats(
      selected,
      (j) => j.propertyTaxPerCapitaCad,
      0,
    ),
  };

  const avgPerCapita = peerStats.perCapitaSpendingCad?.average ?? null;
  const avgDebtShare = peerStats.debtInterestShareOfRevenuePct?.average ?? null;
  const avgPropTax = peerStats.propertyTaxPerCapitaCad?.average ?? null;

  const matrix: ComparisonMatrixItem[] = selected.map((j) => {
    const surplusDeficitPctOfRevenue =
      j.revenueBillions > 0
        ? roundTo((j.surplusDeficitBillions / j.revenueBillions) * 100, 2)
        : null;
    const perCapitaSurplusDeficitCad =
      j.population && j.population > 0
        ? Math.round((j.surplusDeficitBillions * 1_000_000_000) / j.population)
        : null;
    const perCapitaSpendingDiffCad =
      j.perCapitaSpendingCad !== null && avgPerCapita !== null
        ? Math.round(j.perCapitaSpendingCad - avgPerCapita)
        : null;
    const perCapitaSpendingDiffPct =
      j.perCapitaSpendingCad !== null &&
      avgPerCapita !== null &&
      avgPerCapita > 0
        ? roundTo(
            ((j.perCapitaSpendingCad - avgPerCapita) / avgPerCapita) * 100,
            2,
          )
        : null;
    const debtInterestShareDiffPct =
      j.debtInterestShareOfRevenuePct !== null && avgDebtShare !== null
        ? roundTo(j.debtInterestShareOfRevenuePct - avgDebtShare, 2)
        : null;
    const propertyTaxPerCapitaDiffCad =
      j.propertyTaxPerCapitaCad !== null && avgPropTax !== null
        ? Math.round(j.propertyTaxPerCapitaCad - avgPropTax)
        : null;

    const topDept = j.departments[0] ?? null;
    return {
      id: j.id,
      level: j.level,
      province: j.province,
      slug: j.slug,
      name: j.name,
      year: j.year,
      financialYear: j.financialYear,
      revenueBillions: j.revenueBillions,
      spendingBillions: j.spendingBillions,
      surplusDeficitBillions: j.surplusDeficitBillions,
      surplusDeficitPctOfRevenue,
      population: j.population,
      populationSource: j.populationSource,
      perCapitaSpendingCad: j.perCapitaSpendingCad,
      perCapitaRevenueCad: j.perCapitaRevenueCad,
      perCapitaSurplusDeficitCad,
      debtInterestBillions: j.debtInterestBillions,
      debtInterestShareOfRevenuePct: j.debtInterestShareOfRevenuePct,
      netDebtBillions: j.netDebtBillions,
      netDebtPerCapitaCad: j.netDebtPerCapitaCad,
      propertyTaxRevenueBillions: j.propertyTaxRevenueBillions,
      propertyTaxPerCapitaCad: j.propertyTaxPerCapitaCad,
      topDepartment: topDept
        ? {
            name: topDept.name,
            amountBillions: topDept.amountBillions,
            shareOfTotalPct: topDept.shareOfTotalPct,
          }
        : null,
      vsPeerAverage: {
        perCapitaSpendingDiffCad,
        perCapitaSpendingDiffPct,
        debtInterestShareDiffPct,
        propertyTaxPerCapitaDiffCad,
      },
      sourceUrl: j.sourceUrl,
      webPath: j.webPath,
      webUrl: toFullWebUrl(j.webPath),
    };
  });

  return {
    comparedIds: selected.map((j) => j.id),
    unresolvedIds,
    peerStats,
    matrix,
  };
}

export function comparisonToCsv(comparison: ComparisonResult): string {
  const columns = [
    "id",
    "level",
    "province",
    "name",
    "year",
    "financial_year",
    "revenue_billions",
    "spending_billions",
    "surplus_deficit_billions",
    "surplus_deficit_pct_of_revenue",
    "population",
    "per_capita_spending_cad",
    "per_capita_revenue_cad",
    "per_capita_surplus_deficit_cad",
    "peer_avg_per_capita_spending_cad",
    "peer_median_per_capita_spending_cad",
    "per_capita_spending_diff_vs_peer_avg_cad",
    "per_capita_spending_diff_vs_peer_avg_pct",
    "debt_interest_billions",
    "debt_interest_share_of_revenue_pct",
    "peer_avg_debt_interest_share_pct",
    "net_debt_billions",
    "net_debt_per_capita_cad",
    "property_tax_per_capita_cad",
    "peer_avg_property_tax_per_capita_cad",
    "top_department",
    "top_department_share_pct",
    "source_url",
    "web_url",
  ];

  const rows = comparison.matrix.map((item) => ({
    id: item.id,
    level: item.level,
    province: item.province,
    name: item.name,
    year: item.year,
    financial_year: item.financialYear,
    revenue_billions: item.revenueBillions,
    spending_billions: item.spendingBillions,
    surplus_deficit_billions: item.surplusDeficitBillions,
    surplus_deficit_pct_of_revenue: item.surplusDeficitPctOfRevenue,
    population: item.population,
    per_capita_spending_cad: item.perCapitaSpendingCad,
    per_capita_revenue_cad: item.perCapitaRevenueCad,
    per_capita_surplus_deficit_cad: item.perCapitaSurplusDeficitCad,
    peer_avg_per_capita_spending_cad:
      comparison.peerStats.perCapitaSpendingCad?.average ?? null,
    peer_median_per_capita_spending_cad:
      comparison.peerStats.perCapitaSpendingCad?.median ?? null,
    per_capita_spending_diff_vs_peer_avg_cad:
      item.vsPeerAverage.perCapitaSpendingDiffCad,
    per_capita_spending_diff_vs_peer_avg_pct:
      item.vsPeerAverage.perCapitaSpendingDiffPct,
    debt_interest_billions: item.debtInterestBillions,
    debt_interest_share_of_revenue_pct: item.debtInterestShareOfRevenuePct,
    peer_avg_debt_interest_share_pct:
      comparison.peerStats.debtInterestShareOfRevenuePct?.average ?? null,
    net_debt_billions: item.netDebtBillions,
    net_debt_per_capita_cad: item.netDebtPerCapitaCad,
    property_tax_per_capita_cad: item.propertyTaxPerCapitaCad,
    peer_avg_property_tax_per_capita_cad:
      comparison.peerStats.propertyTaxPerCapitaCad?.average ?? null,
    top_department: item.topDepartment?.name ?? "",
    top_department_share_pct: item.topDepartment?.shareOfTotalPct ?? null,
    source_url: item.sourceUrl,
    web_url: item.webUrl,
  }));

  return toCsv(rows, columns);
}

export interface FederalSearchQueryOptions {
  q?: string;
  payers?: string[];
  recipients?: string[];
  awardType?: string;
  fiscalYear?: string;
  minAmount?: number;
  maxAmount?: number;
  province?: string;
  country?: string;
  sort?: string;
  page?: number;
  perPage?: number;
}

export interface CleanFederalSpendingRecord {
  id: string;
  key: string | null;
  recipient: string;
  recipientType: string | null;
  payer: string;
  program: string;
  description: string;
  amount: number;
  awardType: string;
  fiscalYear: string;
  province: string | null;
  city: string | null;
  country: string | null;
  type: string;
  isAggregated: boolean;
  timestamp: string | null;
  sourceUrl: string | null;
  webUrl: string | null;
}

export interface FederalSearchResponsePayload {
  query: {
    q: string;
    filterBy: string | null;
    sortBy: string | null;
    page: number;
    perPage: number;
  };
  found: number;
  totalPages: number;
  searchTimeMs: number;
  records: CleanFederalSpendingRecord[];
  facets: Record<string, TypesenseFacetBucket[]>;
}

export function normalizeFiscalYearFilter(raw: string): string {
  const trimmed = raw.trim();
  const shortMatch = /^(\d{4})-(\d{2})$/.exec(trimmed);
  if (shortMatch) {
    const startYear = Number(shortMatch[1]);
    const endTwoDigits = Number(shortMatch[2]);
    const startCentury = Math.floor(startYear / 100) * 100;
    const endYear =
      endTwoDigits < startYear % 100
        ? startCentury + 100 + endTwoDigits
        : startCentury + endTwoDigits;
    return `${startYear}-${endYear}`;
  }
  return trimmed;
}

export function resolveFederalSortBy(raw: string | null | undefined): {
  value?: string;
  error?: string;
} {
  if (!raw || !raw.trim()) return {};
  const normalized = raw.trim().toLowerCase();
  if (normalized === "relevance") return { value: undefined };
  if (normalized === "amount_desc" || normalized === "amount:desc") {
    return { value: "amount:desc" };
  }
  if (normalized === "amount_asc" || normalized === "amount:asc") {
    return { value: "amount:asc" };
  }
  return {
    error: `Invalid sort "${raw}". Expected one of: relevance, amount_desc, amount_asc.`,
  };
}

function buildRecordWebUrl(record: FederalSpendingRecord): string | null {
  if (record.is_aggregated) {
    return record.source_url ?? null;
  }
  const typeSlug = record.type?.split("/")[1];
  const recordKey = record.key || record.id;
  if (typeSlug && recordKey) {
    return `${BASE_URL}/en/search/${encodeURIComponent(typeSlug)}/${encodeURIComponent(recordKey)}`;
  }
  return record.source_url ?? null;
}

export function sanitizeFederalRecord(
  record: FederalSpendingRecord,
): CleanFederalSpendingRecord {
  return {
    id: record.id,
    key: record.key ?? null,
    recipient: record.recipient ?? "",
    recipientType: record.recipient_type ?? null,
    payer: record.payer ?? "",
    program: record.program ?? "",
    description: record.description ?? "",
    amount: record.amount ?? 0,
    awardType: record.award_type ?? "",
    fiscalYear: record.fiscal_year ?? "",
    province: record.province || null,
    city: record.city || null,
    country: record.country || null,
    type: record.type ?? "",
    isAggregated: Boolean(record.is_aggregated),
    timestamp: record.timestamp ?? null,
    sourceUrl: record.source_url ?? null,
    webUrl: buildRecordWebUrl(record),
  };
}

export function buildTypesenseFilterBy(
  options: FederalSearchQueryOptions,
): string | undefined {
  const clauses: string[] = [];

  const payers = (options.payers ?? []).map((p) => p.trim()).filter(Boolean);
  if (payers.length === 1) {
    clauses.push(`payer:${escapeTypesenseFilterValue(payers[0])}`);
  } else if (payers.length > 1) {
    clauses.push(`payer:[${payers.map(escapeTypesenseFilterValue).join(",")}]`);
  }

  const recipients = (options.recipients ?? [])
    .map((r) => r.trim())
    .filter(Boolean);
  if (recipients.length === 1) {
    clauses.push(`recipient:${escapeTypesenseFilterValue(recipients[0])}`);
  } else if (recipients.length > 1) {
    clauses.push(
      `recipient:[${recipients.map(escapeTypesenseFilterValue).join(",")}]`,
    );
  }

  if (options.awardType && options.awardType.trim()) {
    clauses.push(
      `award_type:=${escapeTypesenseFilterValue(options.awardType.trim().toLowerCase())}`,
    );
  }

  if (options.fiscalYear && options.fiscalYear.trim()) {
    clauses.push(
      `fiscal_year:=${escapeTypesenseFilterValue(normalizeFiscalYearFilter(options.fiscalYear))}`,
    );
  }

  if (options.province && options.province.trim()) {
    clauses.push(
      `province:${escapeTypesenseFilterValue(options.province.trim())}`,
    );
  }

  if (options.country && options.country.trim()) {
    clauses.push(
      `country:${escapeTypesenseFilterValue(options.country.trim())}`,
    );
  }

  if (
    typeof options.minAmount === "number" &&
    Number.isFinite(options.minAmount)
  ) {
    clauses.push(`amount:>=${options.minAmount}`);
  }

  if (
    typeof options.maxAmount === "number" &&
    Number.isFinite(options.maxAmount)
  ) {
    clauses.push(`amount:<=${options.maxAmount}`);
  }

  return clauses.length > 0 ? clauses.join(" && ") : undefined;
}

export async function executeFederalSearch(
  options: FederalSearchQueryOptions,
): Promise<FederalSearchResponsePayload> {
  const q = options.q?.trim() || "*";
  const page = Math.max(options.page ?? 1, 1);
  const perPage = Math.min(Math.max(options.perPage ?? 20, 1), 100);
  const filterBy = buildTypesenseFilterBy(options);
  const sortResolved = resolveFederalSortBy(options.sort);
  if (sortResolved.error) {
    throw new Error(sortResolved.error);
  }

  const result = await searchFederalRecords({
    q,
    filterBy,
    sortBy: sortResolved.value,
    facetBy: "payer,award_type,fiscal_year,province",
    maxFacetValues: 15,
    page,
    perPage,
  });

  const records = result.hits.map(sanitizeFederalRecord);
  const totalPages = result.found > 0 ? Math.ceil(result.found / perPage) : 0;

  return {
    query: {
      q,
      filterBy: filterBy ?? null,
      sortBy: sortResolved.value ?? null,
      page: result.page,
      perPage,
    },
    found: result.found,
    totalPages,
    searchTimeMs: result.searchTimeMs,
    records,
    facets: result.facets,
  };
}

export function federalRecordsToCsv(
  records: CleanFederalSpendingRecord[],
): string {
  const columns = [
    "id",
    "recipient",
    "recipient_type",
    "payer",
    "program",
    "award_type",
    "fiscal_year",
    "amount",
    "province",
    "city",
    "country",
    "timestamp",
    "description",
    "is_aggregated",
    "source_url",
    "web_url",
  ];
  const rows = records.map((r) => ({
    id: r.id,
    recipient: r.recipient,
    recipient_type: r.recipientType ?? "",
    payer: r.payer,
    program: r.program,
    award_type: r.awardType,
    fiscal_year: r.fiscalYear,
    amount: r.amount,
    province: r.province ?? "",
    city: r.city ?? "",
    country: r.country ?? "",
    timestamp: r.timestamp ?? "",
    description: r.description,
    is_aggregated: r.isAggregated,
    source_url: r.sourceUrl ?? "",
    web_url: r.webUrl ?? "",
  }));
  return toCsv(rows, columns);
}

export async function queryAnomalies(options: {
  level?: JurisdictionLevel;
  severity?: AnomalySeverity;
  category?: AnomalyCategory;
  includeGranular?: boolean;
  limit?: number;
}): Promise<{ brief: ContentLeadBrief; formatMarkdown: () => string }> {
  const limit = Math.min(Math.max(options.limit ?? 25, 1), 100);
  const includeGranular = Boolean(options.includeGranular);

  if (includeGranular) {
    const brief = await generateContentBriefs({
      includeGranular: true,
      level: options.level,
      severity: options.severity,
      category: options.category,
      limit,
    });

    return {
      brief,
      formatMarkdown: () => formatLeadsMarkdown(brief),
    };
  }

  const leads = detectMacroAnomalies({
    level: options.level,
    severity: options.severity,
    category: options.category,
    limit,
  });

  const brief: ContentLeadBrief = {
    generatedAt: new Date().toISOString(),
    totalLeads: leads.length,
    macroLeadsCount: leads.length,
    granularLeadsCount: 0,
    jurisdictionsAnalyzed: loadAllJurisdictions({ level: options.level })
      .length,
    leads,
  };

  return {
    brief,
    formatMarkdown: () => formatLeadsMarkdown(brief),
  };
}

export function anomaliesToCsv(leads: SpendingAnomaly[]): string {
  const columns = [
    "id",
    "category",
    "severity",
    "score",
    "level",
    "jurisdiction_id",
    "jurisdiction_name",
    "financial_year",
    "headline",
    "summary",
    "metric_value",
    "metric_formatted",
    "baseline_value",
    "baseline_formatted",
    "delta_pct",
    "content_angle",
    "caveat",
    "primary_citation_label",
    "primary_citation_url",
    "web_path",
    "web_url",
  ];

  const rows = leads.map((lead) => ({
    id: lead.id,
    category: lead.category,
    severity: lead.severity,
    score: lead.score,
    level: lead.level,
    jurisdiction_id: lead.jurisdictionId,
    jurisdiction_name: lead.jurisdictionName,
    financial_year: lead.financialYear,
    headline: lead.headline,
    summary: lead.summary,
    metric_value: lead.metricValue,
    metric_formatted: lead.metricFormatted,
    baseline_value: lead.baselineValue ?? "",
    baseline_formatted: lead.baselineFormatted ?? "",
    delta_pct: lead.deltaPct ?? "",
    content_angle: lead.contentAngle,
    caveat: lead.caveat,
    primary_citation_label: lead.citations[0]?.label ?? "",
    primary_citation_url: lead.citations[0]?.url ?? "",
    web_path: lead.webPath,
    web_url: toFullWebUrl(lead.webPath),
  }));

  return toCsv(rows, columns);
}
