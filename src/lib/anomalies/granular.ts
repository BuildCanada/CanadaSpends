import { BASE_URL } from "@/lib/constants";
import {
  FederalSpendingRecord,
  escapeTypesenseFilterValue,
  searchFederalRecords,
} from "@/lib/typesense";
import {
  AnomalyCitation,
  AnomalySeverity,
  GranularAnomalyOptions,
  SpendingAnomaly,
} from "./types";
import { sortAnomalies } from "./engine";

const DEFAULT_RECENT_FISCAL_YEARS = ["2024-2025", "2023-2024"];

const STATUTORY_INTERGOV_RECIPIENT =
  /^(PROVINCE OF|GOVERNMENT OF|TERRITORY OF|NUNAVUT TERRITORY|NORTHWEST TERRITORIES|YUKON TERRITORY|NAMES WITHHELD|EMPLOYMENT INSURANCE OPERATING ACCOUNT)/i;

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function formatDollarsCompact(amount: number): string {
  const abs = Math.abs(amount);
  const sign = amount < 0 ? "-" : "";
  if (abs >= 1_000_000_000) {
    return `${sign}$${(abs / 1_000_000_000).toFixed(2).replace(/\.00$/, "")}B`;
  }
  if (abs >= 1_000_000) {
    return `${sign}$${(abs / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  }
  return `${sign}$${Math.round(abs).toLocaleString("en-CA")}`;
}

function getRecordWebPath(record: FederalSpendingRecord): string {
  const typeSlug = record.type?.split("/")[1] || "contracts-over-10k";
  const detailKey = encodeURIComponent(String(record.key || record.id));
  return `/search/${typeSlug}/${detailKey}`;
}

function buildRecordCitations(
  record: FederalSpendingRecord,
): AnomalyCitation[] {
  const webPath = getRecordWebPath(record);
  const citations: AnomalyCitation[] = [
    {
      label: `Canada Spends record #${record.id} (${record.payer})`,
      url: `${BASE_URL}${webPath}`,
      recordId: record.id,
    },
  ];
  if (record.source_url && /^https?:\/\/.+/.test(record.source_url.trim())) {
    citations.push({
      label: `Open Canada primary disclosure (${record.fiscal_year})`,
      url: record.source_url.trim(),
      recordId: record.id,
    });
  }
  return citations;
}

function normalizeVendorKey(recipient: string): string {
  return recipient
    .trim()
    .toUpperCase()
    .replace(/\s+/g, " ")
    .replace(/[.,]+$/, "");
}

function formatVendorLabel(recipient: string): string {
  return decodeHtmlEntities(recipient.trim().replace(/\s+/g, " "));
}

function medianNumber(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function analyzeGranularRecords(
  input: {
    contracts: FederalSpendingRecord[];
    grants: FederalSpendingRecord[];
  },
  options: GranularAnomalyOptions = {},
): SpendingAnomaly[] {
  const anomalies: SpendingAnomaly[] = [];
  const minContractAmount = options.minAmount ?? 500_000_000;
  const minGrantAmount = options.minAmount ?? 15_000_000;

  // 1. Standout large single federal contracts
  const contracts = input.contracts.filter(
    (r) =>
      !r.is_aggregated &&
      typeof r.amount === "number" &&
      Number.isFinite(r.amount) &&
      r.amount > 0 &&
      Boolean(r.recipient),
  );

  if (contracts.length > 0 && options.awardType !== "grant") {
    const contractMedian = medianNumber(contracts.map((c) => c.amount));
    const topContracts = contracts
      .filter((c) => c.amount >= minContractAmount)
      .slice(0, 5);

    for (const record of topContracts) {
      const recipient = formatVendorLabel(record.recipient);
      const program = decodeHtmlEntities(record.program || "Federal contract");
      const descLower = (record.description || "").toLowerCase();
      const hasNegativeAmendmentFlag = descLower.includes("negative amendment");
      const hasOmittedDisclosureFlag = descLower.includes(
        "omitted from a previous public disclosure",
      );

      const deltaPct =
        contractMedian > 0
          ? Number(
              (
                ((record.amount - contractMedian) / contractMedian) *
                100
              ).toFixed(1),
            )
          : undefined;

      const severity: AnomalySeverity =
        record.amount >= 2_000_000_000
          ? "high"
          : record.amount >= 750_000_000
            ? "medium"
            : "low";

      const score = Number(
        Math.min(
          94,
          Math.max(
            52,
            52 + Math.log10(Math.max(1, record.amount / 1_000_000)) * 9.5,
          ),
        ).toFixed(1),
      );

      const amendmentCaveat = hasNegativeAmendmentFlag
        ? " Note: the disclosure text flags an omitted negative amendment — verify the Open Canada proactive disclosure record for a potential sign or data-entry anomaly before quoting the headline dollar amount."
        : hasOmittedDisclosureFlag
          ? " Note: this entry was reported as omitted from a prior public disclosure cycle; confirm the original contract date and amendment history in Open Canada."
          : "";

      anomalies.push({
        id: `granular_large_award:contract:${record.id}`,
        category: "granular_large_award",
        severity,
        score,
        level: "federal",
        jurisdictionId: "federal/canada/2024",
        jurisdictionName: "Government of Canada",
        financialYear: record.fiscal_year || "Recent",
        headline: `${formatDollarsCompact(record.amount)} federal contract to ${recipient} (${record.payer})`,
        summary: `Record #${record.id} discloses a ${formatDollarsCompact(record.amount)} contract from ${record.payer} to ${recipient} in FY ${record.fiscal_year} under "${program}".`,
        metricValue: record.amount,
        metricFormatted: formatDollarsCompact(record.amount),
        baselineValue: Math.round(contractMedian),
        baselineFormatted: `${formatDollarsCompact(contractMedian)} (top-${contracts.length} contract median)`,
        deltaPct,
        contentAngle: hasNegativeAmendmentFlag
          ? `Audit Open Canada disclosure #${record.id}: confirm whether this ${formatDollarsCompact(record.amount)} entry to ${recipient} is a real contract total or a negative-amendment reporting error.`
          : `Examine deliverables, procurement competitiveness, and multi-year payout schedule for ${record.payer}'s ${formatDollarsCompact(record.amount)} contract with ${recipient}.`,
        caveat: `Proactive disclosure amounts often represent total multi-year contract ceilings (including amendments), not cash disbursed in a single fiscal year.${amendmentCaveat}`,
        citations: buildRecordCitations(record),
        webPath: getRecordWebPath(record),
      });
    }

    // 2. Vendor concentration across top federal contracts
    const byVendor = new Map<
      string,
      {
        displayName: string;
        records: FederalSpendingRecord[];
        totalAmount: number;
        payers: Set<string>;
        fiscalYears: Set<string>;
      }
    >();

    for (const record of contracts) {
      const key = normalizeVendorKey(record.recipient);
      const entry = byVendor.get(key) ?? {
        displayName: formatVendorLabel(record.recipient),
        records: [],
        totalAmount: 0,
        payers: new Set<string>(),
        fiscalYears: new Set<string>(),
      };
      entry.records.push(record);
      entry.totalAmount += record.amount;
      if (record.payer) entry.payers.add(record.payer);
      if (record.fiscal_year) entry.fiscalYears.add(record.fiscal_year);
      byVendor.set(key, entry);
    }

    const totalPoolAmount = contracts.reduce((sum, r) => sum + r.amount, 0);

    const concentratedVendors = [...byVendor.entries()]
      .filter(([, entry]) => entry.records.length >= 2)
      .sort((a, b) => {
        if (b[1].records.length !== a[1].records.length) {
          return b[1].records.length - a[1].records.length;
        }
        return b[1].totalAmount - a[1].totalAmount;
      })
      .slice(0, 4);

    for (const [vendorKey, entry] of concentratedVendors) {
      const shareOfTopPct =
        totalPoolAmount > 0
          ? Number(((entry.totalAmount / totalPoolAmount) * 100).toFixed(1))
          : 0;
      const payersList = [...entry.payers];
      const fyLabel = [...entry.fiscalYears].sort().join(", ") || "Recent";

      const severity: AnomalySeverity =
        entry.records.length >= 4 || entry.totalAmount >= 2_000_000_000
          ? "high"
          : entry.records.length >= 3 || entry.totalAmount >= 500_000_000
            ? "medium"
            : "low";

      const score = Number(
        Math.min(
          91,
          50 +
            entry.records.length * 5.5 +
            Math.log10(Math.max(1, entry.totalAmount / 1_000_000)) * 5.5,
        ).toFixed(1),
      );

      const citations: AnomalyCitation[] = entry.records
        .slice(0, 3)
        .map((r) => ({
          label: `Record #${r.id} — ${formatDollarsCompact(r.amount)} (${r.payer}, FY ${r.fiscal_year})`,
          url: `${BASE_URL}${getRecordWebPath(r)}`,
          recordId: r.id,
        }));
      const sourceUrl = entry.records.find((r) => r.source_url)?.source_url;
      if (sourceUrl && /^https?:\/\/.+/.test(sourceUrl)) {
        citations.push({
          label: "Open Canada proactive contract disclosures",
          url: sourceUrl,
          recordId: entry.records[0].id,
        });
      }

      anomalies.push({
        id: `granular_vendor_concentration:${vendorKey.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
        category: "granular_vendor_concentration",
        severity,
        score,
        level: "federal",
        jurisdictionId: "federal/canada/2024",
        jurisdictionName: "Government of Canada",
        financialYear: fyLabel,
        headline: `${entry.displayName} holds ${entry.records.length} of the top ${contracts.length} recent federal contracts (${formatDollarsCompact(entry.totalAmount)} combined)`,
        summary: `${entry.displayName} appears ${entry.records.length} times among the top ${contracts.length} disclosed federal contracts (${fyLabel}), totaling ${formatDollarsCompact(entry.totalAmount)} (${shareOfTopPct}% of this top-${contracts.length} pool) across ${payersList.join(", ")}.`,
        metricValue: Number(entry.totalAmount.toFixed(2)),
        metricFormatted: `${formatDollarsCompact(entry.totalAmount)} (${entry.records.length} awards)`,
        baselineValue: Math.round(totalPoolAmount),
        baselineFormatted: `${formatDollarsCompact(totalPoolAmount)} top-${contracts.length} pool`,
        deltaPct: shareOfTopPct,
        contentAngle: `Review why ${entry.displayName} won ${entry.records.length} major awards (${formatDollarsCompact(entry.totalAmount)}) across ${payersList.join(", ")} — checking sole-source vs competitive bidding flags and amendment histories.`,
        caveat:
          "Concentration in top federal contracts is common in specialized sectors (defence platforms, shipbuilding, national telecom infrastructure, and major construction). Disclosed figures represent contract and amendment ceilings rather than annual cash outlays.",
        citations,
        webPath: `/search?records%5Bquery%5D=${encodeURIComponent(entry.displayName)}`,
      });
    }
  }

  // 3. Standout large federal grants / non-provincial transfers
  const grants = input.grants.filter(
    (r) =>
      !r.is_aggregated &&
      typeof r.amount === "number" &&
      Number.isFinite(r.amount) &&
      r.amount >= minGrantAmount &&
      Boolean(r.recipient) &&
      !STATUTORY_INTERGOV_RECIPIENT.test(r.recipient.trim()),
  );

  if (grants.length > 0 && options.awardType !== "contract") {
    const grantMedian = medianNumber(grants.map((g) => g.amount));
    const topGrants = grants.slice(0, 4);

    for (const record of topGrants) {
      const recipient = formatVendorLabel(record.recipient);
      const program = decodeHtmlEntities(record.program || "Federal grant");
      const deltaPct =
        grantMedian > 0
          ? Number(
              (((record.amount - grantMedian) / grantMedian) * 100).toFixed(1),
            )
          : undefined;

      const severity: AnomalySeverity =
        record.amount >= 500_000_000
          ? "high"
          : record.amount >= 100_000_000
            ? "medium"
            : "low";

      const score = Number(
        Math.min(
          86,
          Math.max(
            48,
            45 + Math.log10(Math.max(1, record.amount / 1_000_000)) * 12,
          ),
        ).toFixed(1),
      );

      anomalies.push({
        id: `granular_large_award:grant:${record.id}`,
        category: "granular_large_award",
        severity,
        score,
        level: "federal",
        jurisdictionId: "federal/canada/2024",
        jurisdictionName: "Government of Canada",
        financialYear: record.fiscal_year || "Recent",
        headline: `${formatDollarsCompact(record.amount)} federal grant/transfer to ${recipient} (${record.payer})`,
        summary: `Record #${record.id} discloses a ${formatDollarsCompact(record.amount)} federal transfer/grant from ${record.payer} to ${recipient} in FY ${record.fiscal_year} for "${program}".`,
        metricValue: record.amount,
        metricFormatted: formatDollarsCompact(record.amount),
        baselineValue: Math.round(grantMedian),
        baselineFormatted: `${formatDollarsCompact(grantMedian)} (top-${grants.length} grant median)`,
        deltaPct,
        contentAngle: `Trace the outcomes and sub-recipients behind ${record.payer}'s ${formatDollarsCompact(record.amount)} award to ${recipient} under "${program}".`,
        caveat:
          "Large federal transfer payments to associations, health authorities, and research networks are frequently pass-through or multi-institution funding envelopes redistributed across local municipalities, hospitals, or universities.",
        citations: buildRecordCitations(record),
        webPath: getRecordWebPath(record),
      });
    }
  }

  const sorted = sortAnomalies(anomalies);
  if (options.limit !== undefined && options.limit > 0) {
    return sorted.slice(0, options.limit);
  }
  return sorted;
}

export async function detectGranularAnomalies(
  options: GranularAnomalyOptions = {},
): Promise<SpendingAnomaly[]> {
  try {
    const fyFilter = options.fiscalYear
      ? `fiscal_year:=${escapeTypesenseFilterValue(options.fiscalYear)}`
      : `fiscal_year:=[${DEFAULT_RECENT_FISCAL_YEARS.map(escapeTypesenseFilterValue).join(",")}]`;

    const wantContracts = options.awardType !== "grant";
    const wantGrants = options.awardType !== "contract";

    const [contractsRes, transfersRes, researchGrantsRes] = await Promise.all([
      wantContracts
        ? searchFederalRecords({
            q: "*",
            filterBy: `award_type:=contract && is_aggregated:=false && ${fyFilter}`,
            sortBy: "amount:desc",
            perPage: 50,
          })
        : Promise.resolve(null),
      wantGrants
        ? searchFederalRecords({
            q: "*",
            filterBy: `award_type:=grant && is_aggregated:=false && ${fyFilter}`,
            sortBy: "amount:desc",
            perPage: 50,
          })
        : Promise.resolve(null),
      wantGrants
        ? searchFederalRecords({
            q: "*",
            filterBy: `award_type:=grant && is_aggregated:=false && ${fyFilter} && type:!=[${escapeTypesenseFilterValue("canada-spends.db/transfers")}]`,
            sortBy: "amount:desc",
            perPage: 20,
          })
        : Promise.resolve(null),
    ]);

    let contracts = contractsRes?.hits ?? [];
    const seenGrantIds = new Set<string>();
    let grants: FederalSpendingRecord[] = [];
    for (const hit of [
      ...(transfersRes?.hits ?? []),
      ...(researchGrantsRes?.hits ?? []),
    ]) {
      if (seenGrantIds.has(hit.id)) continue;
      seenGrantIds.add(hit.id);
      grants.push(hit);
    }

    // Fallback without fiscal-year filter if a requested default window returned empty
    if (!options.fiscalYear && wantContracts && contracts.length === 0) {
      const fallback = await searchFederalRecords({
        q: "*",
        filterBy: "award_type:=contract && is_aggregated:=false",
        sortBy: "amount:desc",
        perPage: 50,
      });
      contracts = fallback.hits;
    }
    if (!options.fiscalYear && wantGrants && grants.length === 0) {
      const fallback = await searchFederalRecords({
        q: "*",
        filterBy: "award_type:=grant && is_aggregated:=false",
        sortBy: "amount:desc",
        perPage: 50,
      });
      grants = fallback.hits;
    }

    return analyzeGranularRecords({ contracts, grants }, options);
  } catch {
    // Graceful offline / timeout degradation: never crash macro radar or static pages
    return [];
  }
}
