import fs from "fs";
import path from "path";
import {
  BudgetSankeyInput,
  BudgetSummaryInput,
  JurisdictionLevel,
  NormalizedJurisdiction,
  ValidationOptions,
  ValidationReport,
  normalizeJurisdiction,
  validateJurisdictionBudget,
} from "./schema";

const DATA_DIR = path.join(process.cwd(), "data");

interface RawJurisdictionEntry {
  level: JurisdictionLevel;
  province: string;
  slug: string;
  year: string;
  dirPath: string;
  summary: BudgetSummaryInput;
  sankey: BudgetSankeyInput;
}

let cachedJurisdictions: NormalizedJurisdiction[] | null = null;
let cachedRawEntries: RawJurisdictionEntry[] | null = null;

export function clearBudgetCache(): void {
  cachedJurisdictions = null;
  cachedRawEntries = null;
}

/**
 * Normalized Federal Government FY 2023-24 Public Accounts snapshot matching
 * the figures rendered in src/components/Sankey/index.tsx.
 */
export function getFederalBudgetSnapshot(): NormalizedJurisdiction {
  const summary: BudgetSummaryInput = {
    name: "Government of Canada",
    financialYear: "2023-24",
    source:
      "https://www.canada.ca/en/public-services-procurement/services/payments-accounting/public-accounts/2024.html",
    sources: [
      {
        label: "Public Accounts of Canada 2024 — Volume I",
        url: "https://www.canada.ca/en/public-services-procurement/services/payments-accounting/public-accounts/2024.html",
        scope: "Consolidated Statement of Operations and Accumulated Deficit",
      },
    ],
    totalProvincialSpending: 513.94,
    totalProvincialSpendingFormatted: "$513.94B",
    debtInterest: 47.27,
    netDebt: 1326.8,
    totalDebt: 1411.5,
    totalEmployees: 367_772,
    methodology:
      "Federal consolidated revenue and expense figures from Public Accounts of Canada FY 2023-24, matching the Canada Spends Federal Sankey breakdown.",
  };

  const sankey: BudgetSankeyInput = {
    total: 513.94,
    spending: 513.94,
    revenue: 459.53,
    spending_data: {
      name: "Spending",
      children: [
        { name: "Transfers to Persons (OAS, EI, CCB)", amount: 150.42 },
        {
          name: "Transfers to Provinces & Territories (CHT, CST, Equalization)",
          amount: 100.38,
        },
        { name: "Public Debt Charges", amount: 47.27 },
        { name: "Indigenous Services & Reconciliation", amount: 44.62 },
        { name: "National Defence & Veterans", amount: 40.92 },
        {
          name: "Economy, Innovation, Infrastructure & Transport",
          amount: 47.18,
        },
        { name: "Health, Public Safety & Justice", amount: 34.41 },
        { name: "International Affairs", amount: 19.2 },
        { name: "General Government, CRA & Other Programs", amount: 29.54 },
      ],
    },
    revenue_data: {
      name: "Revenue",
      children: [
        { name: "Individual Income Taxes", amount: 217.7 },
        { name: "Corporate Income Taxes", amount: 82.47 },
        { name: "Goods and Services Tax (GST)", amount: 51.42 },
        { name: "Other Taxes, Excise & Customs Duties", amount: 18.0 },
        { name: "Non-resident Income Taxes", amount: 12.54 },
        { name: "Employment Insurance Premiums", amount: 29.56 },
        { name: "Carbon Taxes", amount: 10.5 },
        { name: "Other Non-tax Revenue", amount: 37.34 },
      ],
    },
  };

  return normalizeJurisdiction({
    level: "federal",
    province: "canada",
    slug: "canada",
    year: "2024",
    summary,
    sankey,
  });
}

function readJson<T>(filePath: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8")) as T;
  } catch {
    return null;
  }
}

function isYearDir(name: string): boolean {
  return /^\d{4}$/.test(name);
}

function discoverRawJurisdictions(): RawJurisdictionEntry[] {
  if (cachedRawEntries) return cachedRawEntries;

  const entries: RawJurisdictionEntry[] = [];

  // 1. Provincial: data/provincial/{province}/{year}
  const provincialRoot = path.join(DATA_DIR, "provincial");
  if (fs.existsSync(provincialRoot)) {
    for (const province of fs.readdirSync(provincialRoot).sort()) {
      const provDir = path.join(provincialRoot, province);
      if (!fs.statSync(provDir).isDirectory()) continue;
      for (const year of fs.readdirSync(provDir).filter(isYearDir).sort()) {
        const yearDir = path.join(provDir, year);
        const summaryPath = path.join(yearDir, "summary.json");
        const sankeyPath = path.join(yearDir, "sankey.json");
        if (!fs.existsSync(summaryPath) || !fs.existsSync(sankeyPath)) continue;
        const summary = readJson<BudgetSummaryInput>(summaryPath);
        const sankey = readJson<BudgetSankeyInput>(sankeyPath);
        if (summary && sankey) {
          entries.push({
            level: "provincial",
            province,
            slug: province,
            year,
            dirPath: path.relative(process.cwd(), yearDir),
            summary,
            sankey,
          });
        }
      }
    }
  }

  // 2. Municipal: data/municipal/{province}/{municipality}/{year}
  const municipalRoot = path.join(DATA_DIR, "municipal");
  if (fs.existsSync(municipalRoot)) {
    for (const province of fs.readdirSync(municipalRoot).sort()) {
      const provDir = path.join(municipalRoot, province);
      if (!fs.statSync(provDir).isDirectory()) continue;
      for (const city of fs.readdirSync(provDir).sort()) {
        const cityDir = path.join(provDir, city);
        if (!fs.statSync(cityDir).isDirectory()) continue;
        for (const year of fs.readdirSync(cityDir).filter(isYearDir).sort()) {
          const yearDir = path.join(cityDir, year);
          const summaryPath = path.join(yearDir, "summary.json");
          const sankeyPath = path.join(yearDir, "sankey.json");
          if (!fs.existsSync(summaryPath) || !fs.existsSync(sankeyPath)) {
            continue;
          }
          const summary = readJson<BudgetSummaryInput>(summaryPath);
          const sankey = readJson<BudgetSankeyInput>(sankeyPath);
          if (summary && sankey) {
            entries.push({
              level: "municipal",
              province,
              slug: city,
              year,
              dirPath: path.relative(process.cwd(), yearDir),
              summary,
              sankey,
            });
          }
        }
      }
    }
  }

  cachedRawEntries = entries;
  return entries;
}

export function loadAllJurisdictions(options?: {
  includeFederal?: boolean;
  level?: JurisdictionLevel;
  province?: string;
  year?: string;
  latestOnly?: boolean;
}): NormalizedJurisdiction[] {
  if (!cachedJurisdictions) {
    const raw = discoverRawJurisdictions();
    const list = [
      getFederalBudgetSnapshot(),
      ...raw.map((entry) =>
        normalizeJurisdiction({
          level: entry.level,
          province: entry.province,
          slug: entry.slug,
          year: entry.year,
          summary: entry.summary,
          sankey: entry.sankey,
        }),
      ),
    ];
    cachedJurisdictions = list.sort((a, b) => {
      const order: Record<JurisdictionLevel, number> = {
        federal: 0,
        provincial: 1,
        municipal: 2,
      };
      if (order[a.level] !== order[b.level]) {
        return order[a.level] - order[b.level];
      }
      if (a.slug !== b.slug) return a.slug.localeCompare(b.slug);
      return Number(b.year) - Number(a.year);
    });
  }

  let result = cachedJurisdictions;
  if (options?.includeFederal === false) {
    result = result.filter((j) => j.level !== "federal");
  }
  if (options?.level) {
    result = result.filter((j) => j.level === options.level);
  }
  if (options?.province) {
    const p = options.province.toLowerCase();
    result = result.filter((j) => j.province.toLowerCase() === p);
  }
  if (options?.year) {
    result = result.filter((j) => j.year === options.year);
  }
  if (options?.latestOnly) {
    const seen = new Set<string>();
    result = result.filter((j) => {
      const k = `${j.level}:${j.province}:${j.slug}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }
  return result;
}

export function getJurisdictionByKey(
  level: JurisdictionLevel,
  slug: string,
  year?: string | null,
): NormalizedJurisdiction | null {
  const all = loadAllJurisdictions({ level });
  const slugLower = slug.toLowerCase();
  const matches = all.filter(
    (j) =>
      j.slug.toLowerCase() === slugLower ||
      `${j.province}/${j.slug}`.toLowerCase() === slugLower,
  );
  if (matches.length === 0) return null;
  if (year) {
    return (
      matches.find((j) => j.year === year || j.financialYear === year) ?? null
    );
  }
  return matches[0];
}

export function getRawJurisdictionSankey(
  level: JurisdictionLevel,
  slug: string,
  year?: string | null,
): BudgetSankeyInput | null {
  if (level === "federal") return null;
  const raw = discoverRawJurisdictions();
  const slugLower = slug.toLowerCase();
  const matches = raw
    .filter(
      (e) =>
        e.level === level &&
        (e.slug.toLowerCase() === slugLower ||
          `${e.province}/${e.slug}`.toLowerCase() === slugLower),
    )
    .sort((a, b) => Number(b.year) - Number(a.year));
  if (matches.length === 0) return null;
  const target = year ? matches.find((m) => m.year === year) : matches[0];
  return target?.sankey ?? null;
}

export function validateAllJurisdictions(
  options: ValidationOptions = {},
): ValidationReport[] {
  const raw = discoverRawJurisdictions();
  return raw.map((entry) => {
    const id =
      entry.level === "municipal"
        ? `municipal/${entry.province}/${entry.slug}/${entry.year}`
        : `provincial/${entry.slug}/${entry.year}`;
    return validateJurisdictionBudget(
      id,
      entry.dirPath,
      entry.summary,
      entry.sankey,
      options,
    );
  });
}

function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function toCsv(
  rows: Array<Record<string, unknown>>,
  columns?: string[],
): string {
  if (rows.length === 0) {
    return columns ? `${columns.join(",")}\n` : "";
  }
  const cols = columns ?? Object.keys(rows[0]);
  const header = cols.map(escapeCsvCell).join(",");
  const lines = rows.map((row) =>
    cols.map((c) => escapeCsvCell(row[c])).join(","),
  );
  return `${header}\n${lines.join("\n")}\n`;
}
