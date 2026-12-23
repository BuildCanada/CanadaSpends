#!/usr/bin/env tsx
/**
 * CanadaSpends Deterministic Canonical Jurisdiction Builder
 *
 * Converts a canonical Public Accounts JSON manifest into:
 *   - summary.json (typed numbers, formatted strings, ministry slugs & shares)
 *   - sankey.json  (BudgetSankeyInput compatible with D3 Sankey without double-counting)
 *   - README.md    (provenance documentation, source links, reconciliation table)
 *
 * Validates strictly via `validateJurisdictionBudget(..., { strict: true })` and
 * refuses to write if any accounting invariant or reconciliation check (>0.5% drift) fails.
 *
 * Usage:
 *   npx tsx scripts/ingest/build-jurisdiction.ts --input <canonical.json> --out <data/...> [--check-only] [--json]
 */

import fs from "fs";
import path from "path";
import {
  BudgetMinistrySummary,
  BudgetSankeyInput,
  BudgetSankeyNode,
  BudgetSourceRef,
  BudgetSummaryInput,
  JurisdictionLevel,
  ValidationReport,
  formatBillions,
  slugify,
  sumSankeyNode,
  validateJurisdictionBudget,
} from "../../src/lib/budgets/schema";

export type AmountUnit = "dollars" | "thousands" | "millions" | "billions";

export interface CanonicalLineItem {
  name: string;
  slug?: string;
  /** Leaf amount in manifest `unit`, or optional reported subtotal when `children` are also given */
  amount?: number;
  children?: CanonicalLineItem[];
}

export interface CanonicalBudgetManifest {
  name: string;
  level?: JurisdictionLevel;
  province?: string;
  slug?: string;
  year?: string;
  financialYear: string;
  /** Monetary unit for all revenue/spending line items */
  unit: AmountUnit;
  /** Optional unit override for headline totals and debt figures (defaults to `unit`) */
  totalsUnit?: AmountUnit;
  source?: string;
  sources?: BudgetSourceRef[];
  reportedTotals?: {
    spending?: number;
    revenue?: number;
    surplusDeficit?: number;
  };
  totalSpending?: number;
  totalRevenue?: number;
  population?: number | null;
  totalEmployees?: number | null;
  netDebt?: number | null;
  totalDebt?: number | null;
  debtInterest?: number | null;
  propertyTaxRevenue?: number | null;
  revenue: CanonicalLineItem[];
  spending: CanonicalLineItem[];
  accountingBasis?: string;
  methodology?: string;
  notes?: string[];
  credits?: string;
  generatedAt?: string;
}

export interface BuildReconciliationMetrics {
  id: string;
  level: JurisdictionLevel;
  unit: AmountUnit;
  totalsUnit: AmountUnit;
  reportedSpendingBillions: number | null;
  computedSpendingBillions: number;
  spendingBillions: number;
  spendingDriftPct: number;
  reportedRevenueBillions: number | null;
  computedRevenueBillions: number;
  revenueBillions: number;
  revenueDriftPct: number;
  reportedBalanceBillions: number | null;
  computedBalanceBillions: number;
  ministriesSumBillions: number;
  ministriesDriftPct: number;
}

export interface BuildJurisdictionOutput {
  id: string;
  outDir: string;
  summary: BudgetSummaryInput;
  sankey: BudgetSankeyInput;
  readme: string;
  reconciliation: BuildReconciliationMetrics;
  validation: ValidationReport;
  precheckErrors: string[];
  ok: boolean;
}

interface CliArgs {
  input: string;
  out: string;
  checkOnly: boolean;
  json: boolean;
  timestamp?: string;
  help: boolean;
}

const UNIT_DIVISOR: Record<AmountUnit, number> = {
  dollars: 1_000_000_000,
  thousands: 1_000_000,
  millions: 1_000,
  billions: 1,
};

const STRICT_DRIFT_LIMIT_PCT = 0.5;

function parseArgs(argv: string[]): CliArgs {
  let input = "";
  let out = "";
  let checkOnly = false;
  let json = false;
  let timestamp: string | undefined;
  let help = false;

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "--input" || token === "-i") {
      const next = argv[i + 1];
      if (!next || next.startsWith("-"))
        throw new Error(`Missing value for ${token}`);
      input = next;
      i += 1;
    } else if (token.startsWith("--input=")) {
      input = token.slice("--input=".length).trim();
    } else if (token === "--out" || token === "-o") {
      const next = argv[i + 1];
      if (!next || next.startsWith("-"))
        throw new Error(`Missing value for ${token}`);
      out = next;
      i += 1;
    } else if (token.startsWith("--out=")) {
      out = token.slice("--out=".length).trim();
    } else if (token === "--check-only") {
      checkOnly = true;
    } else if (token === "--json") {
      json = true;
    } else if (token === "--timestamp") {
      const next = argv[i + 1];
      if (!next || next.startsWith("-"))
        throw new Error("Missing value for --timestamp");
      timestamp = next;
      i += 1;
    } else if (token === "--help" || token === "-h") {
      help = true;
    } else {
      throw new Error(`Unknown argument: ${token}`);
    }
  }

  return { input, out, checkOnly, json, timestamp, help };
}

function printUsage(): void {
  console.log(`Usage: npx tsx scripts/ingest/build-jurisdiction.ts --input <canonical.json> --out <data/...> [options]

Deterministically builds summary.json, sankey.json, and provenance README.md from a
canonical Public Accounts JSON manifest after strict accounting reconciliation (<= 0.5% drift).

Options:
  --input, -i <path>   Canonical Public Accounts JSON manifest (required)
  --out, -o <dir>      Output jurisdiction directory, e.g. data/provincial/quebec/2025
  --check-only         Validate and reconcile without writing any files
  --json               Emit structured JSON report to stdout
  --timestamp <iso>    Optional explicit generatedAt ISO timestamp (omitted by default for determinism)
  --help, -h           Show this help message`);
}

function isValidUnit(value: unknown): value is AmountUnit {
  return (
    value === "dollars" ||
    value === "thousands" ||
    value === "millions" ||
    value === "billions"
  );
}

function roundBillions(value: number): number {
  const rounded = Number(value.toFixed(9));
  return rounded === 0 ? 0 : rounded;
}

function toBillions(value: number, unit: AmountUnit): number {
  return roundBillions(value / UNIT_DIVISOR[unit]);
}

function pctDiff(actual: number, expected: number): number {
  if (expected === 0) return actual === 0 ? 0 : 100;
  return Number(
    ((Math.abs(actual - expected) / Math.abs(expected)) * 100).toFixed(3),
  );
}

function toPosix(p: string): string {
  return p.split(path.sep).join("/");
}

function formatDisplayPath(absPath: string): string {
  const rel = toPosix(path.relative(process.cwd(), absPath));
  return !rel || rel.startsWith("..") ? toPosix(absPath) : rel;
}

function inferIdentity(
  manifest: CanonicalBudgetManifest,
  outDir: string,
): {
  level: JurisdictionLevel;
  province: string;
  slug: string;
  year: string;
  id: string;
} {
  const normalizedOut = toPosix(
    path.relative(process.cwd(), path.resolve(outDir)),
  );
  const stripped = normalizedOut.startsWith("data/")
    ? normalizedOut.slice("data/".length)
    : normalizedOut;
  const parts = stripped.split("/").filter(Boolean);

  let inferredLevel: JurisdictionLevel | undefined;
  let inferredProvince: string | undefined;
  let inferredSlug: string | undefined;
  let inferredYear: string | undefined;

  if (parts[0] === "provincial" && parts.length >= 3) {
    inferredLevel = "provincial";
    inferredProvince = parts[1];
    inferredSlug = parts[1];
    inferredYear = parts[2];
  } else if (parts[0] === "municipal" && parts.length >= 4) {
    inferredLevel = "municipal";
    inferredProvince = parts[1];
    inferredSlug = parts[2];
    inferredYear = parts[3];
  } else if (parts[0] === "federal" && parts.length >= 3) {
    inferredLevel = "federal";
    inferredProvince = "canada";
    inferredSlug = parts[1];
    inferredYear = parts[2];
  }

  const yearMatch = manifest.financialYear.match(/(\d{4})\s*[-/]\s*(\d{2,4})/);
  const fallbackYear = yearMatch
    ? yearMatch[2].length === 2
      ? `${yearMatch[1].slice(0, 2)}${yearMatch[2]}`
      : yearMatch[2]
    : manifest.financialYear.replace(/[^0-9]/g, "").slice(0, 4) || "unknown";

  const level = manifest.level ?? inferredLevel ?? "provincial";
  const slug = manifest.slug ?? inferredSlug ?? slugify(manifest.name);
  const province =
    manifest.province ??
    inferredProvince ??
    (level === "federal" ? "canada" : slug);
  const year = manifest.year ?? inferredYear ?? fallbackYear;

  const id =
    level === "municipal"
      ? `municipal/${province}/${slug}/${year}`
      : level === "provincial"
        ? `provincial/${slug}/${year}`
        : `federal/${slug}/${year}`;

  return { level, province, slug, year, id };
}

function buildSankeyChildren(
  items: CanonicalLineItem[],
  unit: AmountUnit,
  treeName: string,
  errors: string[],
  parentPath: string[] = [],
): BudgetSankeyNode[] {
  const seenNames = new Set<string>();
  const nodes: BudgetSankeyNode[] = [];

  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    const label = typeof item?.name === "string" ? item.name.trim() : "";
    const itemPath = [...parentPath, label || `#${index + 1}`];
    const pathStr = `${treeName}: ${itemPath.join(" > ")}`;

    if (!label) {
      errors.push(`${pathStr} is missing a non-empty name`);
      continue;
    }

    const dedupeKey = label.toLowerCase();
    if (seenNames.has(dedupeKey)) {
      errors.push(
        `${pathStr} duplicates sibling name "${label}" under the same parent`,
      );
    }
    seenNames.add(dedupeKey);

    const hasChildren =
      Array.isArray(item.children) && item.children.length > 0;
    const hasAmount = item.amount !== undefined && item.amount !== null;

    if (
      hasAmount &&
      (typeof item.amount !== "number" || !Number.isFinite(item.amount))
    ) {
      errors.push(
        `${pathStr} has a non-finite amount (${String(item.amount)})`,
      );
      continue;
    }

    if (hasChildren) {
      const childNodes = buildSankeyChildren(
        item.children!,
        unit,
        treeName,
        errors,
        itemPath,
      );
      if (hasAmount) {
        const reportedBillions = toBillions(item.amount!, unit);
        const childrenBillions = roundBillions(
          childNodes.reduce((acc, child) => acc + sumSankeyNode(child), 0),
        );
        const drift = pctDiff(childrenBillions, reportedBillions);
        if (drift > STRICT_DRIFT_LIMIT_PCT) {
          errors.push(
            `${pathStr} subtotal mismatch: children sum ${formatBillions(childrenBillions)} vs reported ${formatBillions(reportedBillions)} (${drift}% drift > ${STRICT_DRIFT_LIMIT_PCT}%)`,
          );
        }
      }
      // Branch nodes intentionally omit `amount` so d3.hierarchy().sum() never double-counts.
      nodes.push({
        name: label,
        children: childNodes,
      });
    } else if (hasAmount) {
      nodes.push({
        name: label,
        amount: toBillions(item.amount!, unit),
      });
    } else {
      errors.push(
        `${pathStr} must provide either a finite numeric amount or non-empty children`,
      );
    }
  }

  return nodes;
}

function detectPropertyTaxRevenue(
  manifest: CanonicalBudgetManifest,
  totalsUnit: AmountUnit,
  revenueRoot: BudgetSankeyNode,
): number | null {
  if (
    typeof manifest.propertyTaxRevenue === "number" &&
    Number.isFinite(manifest.propertyTaxRevenue) &&
    manifest.propertyTaxRevenue > 0
  ) {
    return toBillions(manifest.propertyTaxRevenue, totalsUnit);
  }
  const match = (revenueRoot.children ?? []).find((child) => {
    const label = (child.displayName || child.name || "").toLowerCase();
    return (
      label.includes("property tax") ||
      label.includes("municipal tax") ||
      label.includes("taxation")
    );
  });
  if (!match) return null;
  const total = roundBillions(sumSankeyNode(match));
  return total > 0 ? total : null;
}

function formatSignedBillions(value: number): string {
  const formatted = formatBillions(value);
  return value > 0 ? `+${formatted}` : formatted;
}

function renderProvenanceReadme(params: {
  manifest: CanonicalBudgetManifest;
  id: string;
  level: JurisdictionLevel;
  summary: BudgetSummaryInput;
  sankey: BudgetSankeyInput;
  reconciliation: BuildReconciliationMetrics;
  validation: ValidationReport;
}): string {
  const { manifest, id, level, summary, sankey, reconciliation, validation } =
    params;
  const lines: string[] = [];

  lines.push(`# ${summary.name} — FY ${summary.financialYear} Public Accounts`);
  lines.push("");
  lines.push(
    "This dataset was deterministically built from official Public Accounts figures using `scripts/ingest/build-jurisdiction.ts` and verified under strict accounting reconciliation (`<= 0.5%` tolerance).",
  );
  lines.push("");

  lines.push("## Overview");
  lines.push("");
  lines.push(`- **Jurisdiction ID:** \`${id}\``);
  lines.push(`- **Level:** ${level}`);
  lines.push(`- **Fiscal Year:** ${summary.financialYear}`);
  lines.push(
    `- **Source Table Unit:** ${reconciliation.unit} (converted to CAD billions)`,
  );
  if (reconciliation.totalsUnit !== reconciliation.unit) {
    lines.push(
      `- **Headline/Debt Unit:** ${reconciliation.totalsUnit} (converted to CAD billions)`,
    );
  }
  if (manifest.accountingBasis) {
    lines.push(`- **Accounting Basis:** ${manifest.accountingBasis}`);
  }
  if (typeof summary.population === "number") {
    lines.push(
      `- **Population:** ${summary.population.toLocaleString("en-CA")}`,
    );
  }
  if (typeof summary.totalEmployees === "number") {
    lines.push(
      `- **Public Service Employees (FTE):** ${summary.totalEmployees.toLocaleString("en-CA")}`,
    );
  }
  lines.push("");

  lines.push("## Official Sources");
  lines.push("");
  const sources = summary.sources ?? [];
  for (const src of sources) {
    const scopeSuffix = src.scope ? ` — ${src.scope}` : "";
    lines.push(`- [${src.label}](${src.url})${scopeSuffix}`);
  }
  lines.push("");

  lines.push("## Accounting Reconciliation");
  lines.push("");
  lines.push(
    "| Metric | Reported (CAD B) | Tree / Component Sum (CAD B) | Drift | Status |",
  );
  lines.push("| --- | ---: | ---: | ---: | --- |");

  const spendReported =
    reconciliation.reportedSpendingBillions !== null
      ? reconciliation.reportedSpendingBillions.toFixed(6)
      : `${reconciliation.spendingBillions.toFixed(6)} (derived)`;
  const revReported =
    reconciliation.reportedRevenueBillions !== null
      ? reconciliation.reportedRevenueBillions.toFixed(6)
      : `${reconciliation.revenueBillions.toFixed(6)} (derived)`;
  const balanceReported =
    reconciliation.reportedBalanceBillions !== null
      ? reconciliation.reportedBalanceBillions.toFixed(6)
      : "—";

  lines.push(
    `| Total Spending | ${spendReported} | ${reconciliation.computedSpendingBillions.toFixed(6)} | ${reconciliation.spendingDriftPct.toFixed(3)}% | ${reconciliation.spendingDriftPct <= STRICT_DRIFT_LIMIT_PCT ? "PASS" : "FAIL"} |`,
  );
  lines.push(
    `| Total Revenue | ${revReported} | ${reconciliation.computedRevenueBillions.toFixed(6)} | ${reconciliation.revenueDriftPct.toFixed(3)}% | ${reconciliation.revenueDriftPct <= STRICT_DRIFT_LIMIT_PCT ? "PASS" : "FAIL"} |`,
  );
  lines.push(
    `| Ministries Sum vs Summary Total | ${reconciliation.spendingBillions.toFixed(6)} | ${reconciliation.ministriesSumBillions.toFixed(6)} | ${reconciliation.ministriesDriftPct.toFixed(3)}% | ${reconciliation.ministriesDriftPct <= STRICT_DRIFT_LIMIT_PCT ? "PASS" : "FAIL"} |`,
  );
  lines.push(
    `| Surplus / (Deficit) | ${balanceReported} | ${reconciliation.computedBalanceBillions.toFixed(6)} | — | ${reconciliation.computedBalanceBillions >= 0 ? "Surplus" : "Deficit"} |`,
  );
  lines.push("");

  lines.push("## Key Fiscal Figures");
  lines.push("");
  lines.push("| Metric | Value |");
  lines.push("| --- | ---: |");
  lines.push(
    `| Total Spending | ${formatBillions(reconciliation.spendingBillions)} |`,
  );
  lines.push(
    `| Total Revenue | ${formatBillions(reconciliation.revenueBillions)} |`,
  );
  lines.push(
    `| Budget Balance | ${formatSignedBillions(reconciliation.computedBalanceBillions)} |`,
  );
  if (typeof summary.perCapitaSpending === "number") {
    lines.push(
      `| Per-Capita Spending | $${summary.perCapitaSpending.toLocaleString("en-CA")} |`,
    );
  }
  if (typeof summary.debtInterest === "number") {
    const share =
      reconciliation.revenueBillions > 0
        ? ` (${((summary.debtInterest / reconciliation.revenueBillions) * 100).toFixed(2)}% of revenue)`
        : "";
    lines.push(
      `| Debt Servicing / Interest | ${formatBillions(summary.debtInterest)}${share} |`,
    );
  }
  if (typeof summary.netDebt === "number") {
    lines.push(`| Net Debt | ${formatBillions(summary.netDebt)} |`);
  }
  if (typeof summary.totalDebt === "number") {
    lines.push(`| Total Debt | ${formatBillions(summary.totalDebt)} |`);
  }
  if (typeof summary.propertyTaxRevenue === "number") {
    lines.push(
      `| Property Tax Revenue | ${formatBillions(summary.propertyTaxRevenue)} |`,
    );
  }
  if (typeof summary.propertyTaxPerCapita === "number") {
    lines.push(
      `| Property Tax Per Capita | $${summary.propertyTaxPerCapita.toLocaleString("en-CA")} |`,
    );
  }
  lines.push("");

  if (summary.ministries && summary.ministries.length > 0) {
    lines.push("## Top-Level Spending Breakdown");
    lines.push("");
    lines.push(
      "| Department / Ministry | Amount (CAD B) | Formatted | Share |",
    );
    lines.push("| --- | ---: | ---: | ---: |");
    for (const m of summary.ministries) {
      lines.push(
        `| ${m.name} | ${m.totalSpending.toFixed(6)} | ${m.totalSpendingFormatted ?? formatBillions(m.totalSpending)} | ${m.percentageFormatted ?? "—"} |`,
      );
    }
    lines.push("");
  }

  const revenueChildren = sankey.revenue_data.children ?? [];
  if (revenueChildren.length > 0) {
    const revRows = revenueChildren
      .map((child) => {
        const name = (child.displayName || child.name || "").trim();
        const amt = roundBillions(sumSankeyNode(child));
        const share =
          reconciliation.revenueBillions > 0
            ? (amt / reconciliation.revenueBillions) * 100
            : 0;
        return { name, amt, share };
      })
      .sort((a, b) => b.amt - a.amt || a.name.localeCompare(b.name));

    lines.push("## Top-Level Revenue Breakdown");
    lines.push("");
    lines.push("| Revenue Stream | Amount (CAD B) | Formatted | Share |");
    lines.push("| --- | ---: | ---: | ---: |");
    for (const r of revRows) {
      lines.push(
        `| ${r.name} | ${r.amt.toFixed(6)} | ${formatBillions(r.amt)} | ${r.share.toFixed(1)}% |`,
      );
    }
    lines.push("");
  }

  if (summary.methodology) {
    lines.push("## Methodology");
    lines.push("");
    lines.push(summary.methodology);
    lines.push("");
  }

  if (manifest.notes && manifest.notes.length > 0) {
    lines.push("## Notes");
    lines.push("");
    for (const note of manifest.notes) {
      lines.push(`- ${note}`);
    }
    lines.push("");
  }

  lines.push("## Strict Validation Checks");
  lines.push("");
  lines.push("| Check | Severity | Details |");
  lines.push("| --- | --- | --- |");
  for (const check of validation.checks) {
    lines.push(
      `| \`${check.code}\` | ${check.severity.toUpperCase()} | ${check.message} |`,
    );
  }
  lines.push("");

  if (summary.credits) {
    lines.push("## Credits");
    lines.push("");
    lines.push(summary.credits);
    lines.push("");
  }

  return `${lines.join("\n").trimEnd()}\n`;
}

export function buildJurisdictionFromManifest(
  manifest: CanonicalBudgetManifest,
  outDir: string,
  options: { timestamp?: string } = {},
): BuildJurisdictionOutput {
  const precheckErrors: string[] = [];

  if (!manifest || typeof manifest !== "object") {
    throw new Error("Manifest root must be a JSON object");
  }
  if (typeof manifest.name !== "string" || !manifest.name.trim()) {
    precheckErrors.push("Manifest is missing required non-empty `name`");
  }
  if (
    typeof manifest.financialYear !== "string" ||
    !manifest.financialYear.trim()
  ) {
    precheckErrors.push(
      "Manifest is missing required non-empty `financialYear`",
    );
  }
  if (!isValidUnit(manifest.unit)) {
    precheckErrors.push(
      `Manifest \`unit\` must be one of "dollars", "thousands", "millions", or "billions" (got ${String(manifest.unit)})`,
    );
  }
  if (manifest.totalsUnit !== undefined && !isValidUnit(manifest.totalsUnit)) {
    precheckErrors.push(
      `Manifest \`totalsUnit\` must be one of "dollars", "thousands", "millions", or "billions" (got ${String(manifest.totalsUnit)})`,
    );
  }
  if (!Array.isArray(manifest.spending) || manifest.spending.length === 0) {
    precheckErrors.push("Manifest must contain a non-empty `spending` array");
  }
  if (!Array.isArray(manifest.revenue) || manifest.revenue.length === 0) {
    precheckErrors.push("Manifest must contain a non-empty `revenue` array");
  }

  const unit: AmountUnit = isValidUnit(manifest.unit)
    ? manifest.unit
    : "millions";
  const totalsUnit: AmountUnit =
    manifest.totalsUnit && isValidUnit(manifest.totalsUnit)
      ? manifest.totalsUnit
      : unit;

  const identity = inferIdentity(manifest, outDir);

  const spendingChildren = Array.isArray(manifest.spending)
    ? buildSankeyChildren(manifest.spending, unit, "spending", precheckErrors)
    : [];
  const revenueChildren = Array.isArray(manifest.revenue)
    ? buildSankeyChildren(manifest.revenue, unit, "revenue", precheckErrors)
    : [];

  const spendingData: BudgetSankeyNode = {
    name: "Spending",
    children: spendingChildren,
  };
  const revenueData: BudgetSankeyNode = {
    name: "Revenue",
    children: revenueChildren,
  };

  const computedSpendingBillions = roundBillions(sumSankeyNode(spendingData));
  const computedRevenueBillions = roundBillions(sumSankeyNode(revenueData));

  const rawReportedSpending =
    manifest.reportedTotals?.spending ?? manifest.totalSpending;
  const rawReportedRevenue =
    manifest.reportedTotals?.revenue ?? manifest.totalRevenue;
  const rawReportedBalance = manifest.reportedTotals?.surplusDeficit;

  let reportedSpendingBillions: number | null = null;
  if (rawReportedSpending !== undefined) {
    if (
      typeof rawReportedSpending !== "number" ||
      !Number.isFinite(rawReportedSpending)
    ) {
      precheckErrors.push("reportedTotals.spending must be a finite number");
    } else {
      reportedSpendingBillions = toBillions(rawReportedSpending, totalsUnit);
    }
  }

  let reportedRevenueBillions: number | null = null;
  if (rawReportedRevenue !== undefined) {
    if (
      typeof rawReportedRevenue !== "number" ||
      !Number.isFinite(rawReportedRevenue)
    ) {
      precheckErrors.push("reportedTotals.revenue must be a finite number");
    } else {
      reportedRevenueBillions = toBillions(rawReportedRevenue, totalsUnit);
    }
  }

  let reportedBalanceBillions: number | null = null;
  if (rawReportedBalance !== undefined) {
    if (
      typeof rawReportedBalance !== "number" ||
      !Number.isFinite(rawReportedBalance)
    ) {
      precheckErrors.push(
        "reportedTotals.surplusDeficit must be a finite number",
      );
    } else {
      reportedBalanceBillions = toBillions(rawReportedBalance, totalsUnit);
    }
  }

  const spendingBillions = reportedSpendingBillions ?? computedSpendingBillions;
  const revenueBillions = reportedRevenueBillions ?? computedRevenueBillions;
  const totalBillions = roundBillions(
    Math.max(spendingBillions, revenueBillions),
  );
  const computedBalanceBillions = roundBillions(
    revenueBillions - spendingBillions,
  );

  if (reportedBalanceBillions !== null) {
    const allowedDiff = Math.max(
      0.005,
      totalBillions * (STRICT_DRIFT_LIMIT_PCT / 100),
    );
    const balanceAbsDiff = Math.abs(
      computedBalanceBillions - reportedBalanceBillions,
    );
    if (balanceAbsDiff > allowedDiff) {
      precheckErrors.push(
        `Reported surplus/deficit (${formatSignedBillions(reportedBalanceBillions)}) disagrees with revenue - spending (${formatSignedBillions(computedBalanceBillions)}) by ${formatBillions(balanceAbsDiff)}`,
      );
    }
  }

  const sankey: BudgetSankeyInput = {
    total: totalBillions,
    spending: spendingBillions,
    revenue: revenueBillions,
    ...(typeof manifest.population === "number" &&
    Number.isFinite(manifest.population) &&
    manifest.population > 0
      ? { population: Math.round(manifest.population) }
      : {}),
    spending_data: spendingData,
    revenue_data: revenueData,
  };

  // Build ministries summary preserving optional explicit slug from manifest items
  const slugByName = new Map<string, string>();
  if (Array.isArray(manifest.spending)) {
    for (const item of manifest.spending) {
      if (item?.name && item.slug) {
        slugByName.set(item.name.trim().toLowerCase(), item.slug.trim());
      }
    }
  }

  const ministries: BudgetMinistrySummary[] = spendingChildren
    .map((child) => {
      const name = (child.displayName || child.name || "").trim();
      const amount = roundBillions(sumSankeyNode(child));
      const pct =
        spendingBillions > 0
          ? Number(((amount / spendingBillions) * 100).toFixed(4))
          : 0;
      const slug = slugByName.get(name.toLowerCase()) ?? slugify(name);
      return {
        name,
        slug,
        totalSpending: amount,
        totalSpendingFormatted: formatBillions(amount),
        percentage: pct,
        percentageFormatted: `${pct.toFixed(1)}%`,
      };
    })
    .sort(
      (a, b) =>
        b.totalSpending - a.totalSpending || a.name.localeCompare(b.name),
    );

  const ministriesSumBillions = roundBillions(
    ministries.reduce((acc, m) => acc + m.totalSpending, 0),
  );

  // Normalize sources
  const cleanedSources: BudgetSourceRef[] = Array.isArray(manifest.sources)
    ? manifest.sources
        .filter(
          (s) => s && typeof s.label === "string" && typeof s.url === "string",
        )
        .map((s) => ({
          label: s.label.trim(),
          url: s.url.trim(),
          ...(s.scope ? { scope: s.scope.trim() } : {}),
        }))
    : [];

  const primarySourceUrl =
    (typeof manifest.source === "string" ? manifest.source.trim() : "") ||
    cleanedSources[0]?.url ||
    "";

  const finalSources: BudgetSourceRef[] =
    cleanedSources.length > 0
      ? cleanedSources
      : primarySourceUrl
        ? [
            {
              label: `${manifest.name?.trim() || identity.slug} Public Accounts (${manifest.financialYear})`,
              url: primarySourceUrl,
            },
          ]
        : [];

  const population =
    typeof manifest.population === "number" &&
    Number.isFinite(manifest.population) &&
    manifest.population > 0
      ? Math.round(manifest.population)
      : null;

  const totalEmployees =
    typeof manifest.totalEmployees === "number" &&
    Number.isFinite(manifest.totalEmployees)
      ? Math.round(manifest.totalEmployees)
      : null;

  const convertOptionalMoney = (
    val: number | null | undefined,
    fieldName: string,
  ): number | null | undefined => {
    if (val === undefined) return undefined;
    if (val === null) return null;
    if (typeof val !== "number" || !Number.isFinite(val)) {
      precheckErrors.push(
        `Field \`${fieldName}\` must be a finite number or null`,
      );
      return null;
    }
    return toBillions(val, totalsUnit);
  };

  const netDebt = convertOptionalMoney(manifest.netDebt, "netDebt");
  const totalDebt = convertOptionalMoney(manifest.totalDebt, "totalDebt");
  const debtInterest = convertOptionalMoney(
    manifest.debtInterest,
    "debtInterest",
  );

  const perCapitaSpending =
    population !== null
      ? Math.round((spendingBillions * 1_000_000_000) / population)
      : undefined;

  const propertyTaxRevenue =
    identity.level === "municipal"
      ? detectPropertyTaxRevenue(manifest, totalsUnit, revenueData)
      : null;
  const propertyTaxPerCapita =
    propertyTaxRevenue !== null && population !== null
      ? Math.round((propertyTaxRevenue * 1_000_000_000) / population)
      : undefined;

  const methodology =
    manifest.methodology?.trim() ||
    (manifest.accountingBasis
      ? `Figures sourced from official ${manifest.name} FY ${manifest.financialYear} Public Accounts (${manifest.accountingBasis}).`
      : undefined);

  const generatedAt = options.timestamp ?? manifest.generatedAt;

  const summary: BudgetSummaryInput = {
    name: (manifest.name ?? "").trim(),
    financialYear: (manifest.financialYear ?? "").trim(),
    source: primarySourceUrl,
    sources: finalSources,
    totalProvincialSpending: spendingBillions,
    totalProvincialSpendingFormatted: formatBillions(spendingBillions),
    budgetBalance: computedBalanceBillions,
    budgetBalanceFormatted: formatSignedBillions(computedBalanceBillions),
    ...(population !== null ? { population } : {}),
    ...(perCapitaSpending !== undefined ? { perCapitaSpending } : {}),
    ...(totalEmployees !== null ? { totalEmployees } : {}),
    ...(netDebt !== undefined ? { netDebt } : {}),
    ...(totalDebt !== undefined ? { totalDebt } : {}),
    ...(debtInterest !== undefined ? { debtInterest } : {}),
    ...(propertyTaxRevenue !== null
      ? {
          propertyTaxRevenue,
          propertyTaxRevenueFormatted: formatBillions(propertyTaxRevenue),
        }
      : {}),
    ...(propertyTaxPerCapita !== undefined ? { propertyTaxPerCapita } : {}),
    ministries,
    ...(methodology ? { methodology } : {}),
    ...(manifest.credits ? { credits: manifest.credits.trim() } : {}),
    ...(generatedAt ? { generatedAt } : {}),
  };

  const relOutPath = formatDisplayPath(path.resolve(outDir));
  const validation = validateJurisdictionBudget(
    identity.id,
    relOutPath,
    summary,
    sankey,
    { strict: true },
  );

  const reconciliation: BuildReconciliationMetrics = {
    id: identity.id,
    level: identity.level,
    unit,
    totalsUnit,
    reportedSpendingBillions,
    computedSpendingBillions,
    spendingBillions,
    spendingDriftPct: pctDiff(computedSpendingBillions, spendingBillions),
    reportedRevenueBillions,
    computedRevenueBillions,
    revenueBillions,
    revenueDriftPct: pctDiff(computedRevenueBillions, revenueBillions),
    reportedBalanceBillions,
    computedBalanceBillions,
    ministriesSumBillions,
    ministriesDriftPct: pctDiff(ministriesSumBillions, spendingBillions),
  };

  const readme = renderProvenanceReadme({
    manifest,
    id: identity.id,
    level: identity.level,
    summary,
    sankey,
    reconciliation,
    validation,
  });

  const ok = precheckErrors.length === 0 && validation.ok;

  return {
    id: identity.id,
    outDir: path.resolve(outDir),
    summary,
    sankey,
    readme,
    reconciliation,
    validation,
    precheckErrors,
    ok,
  };
}

function main(): void {
  let args: CliArgs;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
    printUsage();
    process.exit(2);
  }

  if (args.help) {
    printUsage();
    process.exit(0);
  }

  if (!args.input) {
    console.error("Error: --input <canonical.json> is required");
    printUsage();
    process.exit(2);
  }

  const inputPath = path.resolve(args.input);
  if (!fs.existsSync(inputPath)) {
    console.error(`Error: Input file not found: ${args.input}`);
    process.exit(1);
  }

  let manifest: CanonicalBudgetManifest;
  try {
    manifest = JSON.parse(
      fs.readFileSync(inputPath, "utf8"),
    ) as CanonicalBudgetManifest;
  } catch (err) {
    console.error(
      `Error: Failed to parse manifest JSON (${args.input}): ${err instanceof Error ? err.message : String(err)}`,
    );
    process.exit(1);
  }

  let outDir = args.out;
  if (!outDir) {
    if (!args.checkOnly) {
      console.error(
        "Error: --out <dir> is required unless --check-only is specified",
      );
      printUsage();
      process.exit(2);
    }
    const inferred = inferIdentity(manifest, "data");
    outDir = path.join("data", inferred.id);
  }

  const result = buildJurisdictionFromManifest(manifest, outDir, {
    timestamp: args.timestamp,
  });

  if (!result.ok) {
    if (args.json) {
      console.log(
        JSON.stringify(
          {
            ok: false,
            id: result.id,
            written: false,
            reconciliation: result.reconciliation,
            precheckErrors: result.precheckErrors,
            validation: result.validation,
          },
          null,
          2,
        ),
      );
    } else {
      console.error(
        `FAILED strict reconciliation for ${result.id} — refusing to write files.`,
      );
      for (const err of result.precheckErrors) {
        console.error(`  [PRECHECK ERROR] ${err}`);
      }
      for (const check of result.validation.checks) {
        if (check.severity !== "pass") {
          console.error(
            `  [${check.severity.toUpperCase()}] ${check.code}: ${check.message}`,
          );
        }
      }
    }
    process.exit(1);
  }

  if (!args.checkOnly) {
    fs.mkdirSync(result.outDir, { recursive: true });
    fs.writeFileSync(
      path.join(result.outDir, "summary.json"),
      `${JSON.stringify(result.summary, null, 2)}\n`,
      "utf8",
    );
    fs.writeFileSync(
      path.join(result.outDir, "sankey.json"),
      `${JSON.stringify(result.sankey, null, 2)}\n`,
      "utf8",
    );
    fs.writeFileSync(
      path.join(result.outDir, "README.md"),
      result.readme,
      "utf8",
    );
  }

  if (args.json) {
    console.log(
      JSON.stringify(
        {
          ok: true,
          id: result.id,
          written: !args.checkOnly,
          outDir: formatDisplayPath(result.outDir),
          reconciliation: result.reconciliation,
          validation: result.validation,
        },
        null,
        2,
      ),
    );
  } else {
    const action = args.checkOnly
      ? "Validated (check-only)"
      : "Built and verified";
    const relOut = formatDisplayPath(result.outDir);
    console.log(`${action} ${result.id}`);
    console.log(
      `  Spending: ${formatBillions(result.reconciliation.spendingBillions)} (drift ${result.reconciliation.spendingDriftPct.toFixed(3)}%)`,
    );
    console.log(
      `  Revenue:  ${formatBillions(result.reconciliation.revenueBillions)} (drift ${result.reconciliation.revenueDriftPct.toFixed(3)}%)`,
    );
    console.log(
      `  Balance:  ${formatSignedBillions(result.reconciliation.computedBalanceBillions)}`,
    );
    console.log(
      `  Strict validation: PASS (${result.validation.checks.length} checks, ${result.validation.warningCount} warn, 0 error)`,
    );
    if (!args.checkOnly) {
      console.log(`  Wrote:`);
      console.log(`    - ${relOut}/summary.json`);
      console.log(`    - ${relOut}/sankey.json`);
      console.log(`    - ${relOut}/README.md`);
    }
  }
}

const isDirectRun =
  typeof process.argv[1] === "string" &&
  path
    .resolve(process.argv[1])
    .endsWith(path.join("scripts", "ingest", "build-jurisdiction.ts"));

if (isDirectRun) {
  main();
}
