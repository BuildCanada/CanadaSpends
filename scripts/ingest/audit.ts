#!/usr/bin/env tsx
/**
 * CanadaSpends Budget Accounting Auditor
 *
 * Audits provincial and municipal jurisdiction budgets in `data/` using
 * `validateAllJurisdictions` / `validateJurisdictionBudget`.
 *
 * Usage:
 *   npx tsx scripts/ingest/audit.ts [--strict] [--json] [--target <path>] [--verbose] [--no-color]
 */

import fs from "fs";
import path from "path";
import {
  BudgetSankeyInput,
  BudgetSummaryInput,
  ValidationCheck,
  ValidationOptions,
  ValidationReport,
  formatBillions,
  parseNumeric,
  validateJurisdictionBudget,
} from "../../src/lib/budgets/schema";
import {
  clearBudgetCache,
  validateAllJurisdictions,
} from "../../src/lib/budgets/loader";

interface CliArgs {
  strict: boolean;
  json: boolean;
  verbose: boolean;
  noColor: boolean;
  failOnWarn: boolean;
  help: boolean;
  targets: string[];
}

export interface AuditRow {
  id: string;
  path: string;
  financialYear: string;
  spendingBillions: number | null;
  revenueBillions: number | null;
  surplusDeficitBillions: number | null;
  spendingTreeDriftPct: number | null;
  revenueTreeDriftPct: number | null;
  summaryDriftPct: number | null;
  ministriesDriftPct: number | null;
  passCount: number;
  warnCount: number;
  errorCount: number;
  ok: boolean;
  report: ValidationReport;
}

export interface AuditResult {
  mode: "strict" | "default";
  ok: boolean;
  jurisdictionCount: number;
  passingCount: number;
  warningOnlyCount: number;
  failedCount: number;
  totalChecks: {
    pass: number;
    warn: number;
    error: number;
  };
  jurisdictions: AuditRow[];
}

function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = {
    strict: false,
    json: false,
    verbose: false,
    noColor: false,
    failOnWarn: false,
    help: false,
    targets: [],
  };

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "--strict") {
      args.strict = true;
    } else if (token === "--json") {
      args.json = true;
    } else if (token === "--verbose" || token === "-v") {
      args.verbose = true;
    } else if (token === "--no-color") {
      args.noColor = true;
    } else if (token === "--fail-on-warn") {
      args.failOnWarn = true;
    } else if (token === "--help" || token === "-h") {
      args.help = true;
    } else if (token === "--target" || token === "-t") {
      const next = argv[i + 1];
      if (!next || next.startsWith("-")) {
        throw new Error(`Missing path value for ${token}`);
      }
      args.targets.push(next);
      i += 1;
    } else if (token.startsWith("--target=")) {
      const value = token.slice("--target=".length).trim();
      if (!value) {
        throw new Error("Empty value for --target=");
      }
      args.targets.push(value);
    } else {
      throw new Error(`Unknown argument: ${token}`);
    }
  }

  return args;
}

function printUsage(): void {
  console.log(`Usage: npx tsx scripts/ingest/audit.ts [options]

Audits provincial and municipal budget datasets against CanadaSpends accounting invariants.

Options:
  --strict           Enforce strict tolerances (<=0.25% warn, <=0.5% error, typed numeric totals)
  --json             Output structured JSON instead of a table
  --target <path>    Audit a specific budget directory or subtree (repeatable)
  --fail-on-warn     Exit non-zero if any warning check occurs
  --verbose, -v      Show passing checks in addition to warnings and errors
  --no-color         Disable ANSI color output
  --help, -h         Show this help message`);
}

function toPosix(filePath: string): string {
  return filePath.split(path.sep).join("/");
}

function formatDisplayPath(absPath: string): string {
  const rel = toPosix(path.relative(process.cwd(), absPath));
  return !rel || rel.startsWith("..") ? toPosix(absPath) : rel;
}

function inferJurisdictionId(dirPath: string): string {
  const abs = path.resolve(dirPath);
  const rel = toPosix(path.relative(process.cwd(), abs));
  const dataPrefix = "data/";
  const trimmed = rel.startsWith(dataPrefix)
    ? rel.slice(dataPrefix.length)
    : rel;
  const parts = trimmed.split("/").filter(Boolean);

  if (parts[0] === "provincial" && parts.length >= 3) {
    return `provincial/${parts[1]}/${parts[2]}`;
  }
  if (parts[0] === "municipal" && parts.length >= 4) {
    return `municipal/${parts[1]}/${parts[2]}/${parts[3]}`;
  }
  return formatDisplayPath(abs);
}

function readJsonStrict<T>(filePath: string): {
  data: T | null;
  error?: string;
} {
  if (!fs.existsSync(filePath)) {
    return {
      data: null,
      error: `Missing file: ${toPosix(path.relative(process.cwd(), filePath))}`,
    };
  }
  try {
    const raw = fs.readFileSync(filePath, "utf8");
    return { data: JSON.parse(raw) as T };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      data: null,
      error: `Invalid JSON in ${toPosix(path.relative(process.cwd(), filePath))}: ${message}`,
    };
  }
}

function findCheckDrift(
  checks: ValidationCheck[],
  code: string,
): number | null {
  const found = checks.find((c) => c.code === code);
  return typeof found?.diffPct === "number" ? found.diffPct : null;
}

function buildAuditRow(
  report: ValidationReport,
  summary: BudgetSummaryInput | null,
  sankey: BudgetSankeyInput | null,
): AuditRow {
  const spending = sankey ? parseNumeric(sankey.spending) : null;
  const revenue = sankey ? parseNumeric(sankey.revenue) : null;
  const surplusDeficit =
    spending !== null && revenue !== null
      ? Number((revenue - spending).toFixed(6))
      : null;

  const passCount = report.checks.filter((c) => c.severity === "pass").length;

  return {
    id: report.id,
    path: toPosix(report.path),
    financialYear: summary?.financialYear ?? "—",
    spendingBillions: spending,
    revenueBillions: revenue,
    surplusDeficitBillions: surplusDeficit,
    spendingTreeDriftPct: findCheckDrift(
      report.checks,
      "spending_tree_reconciles",
    ),
    revenueTreeDriftPct: findCheckDrift(
      report.checks,
      "revenue_tree_reconciles",
    ),
    summaryDriftPct: findCheckDrift(
      report.checks,
      "summary_matches_sankey_spending",
    ),
    ministriesDriftPct: findCheckDrift(
      report.checks,
      "ministries_sum_reconciles",
    ),
    passCount,
    warnCount: report.warningCount,
    errorCount: report.errorCount,
    ok: report.ok,
    report,
  };
}

function makeErrorRow(
  id: string,
  dirPath: string,
  code: string,
  message: string,
): AuditRow {
  const report: ValidationReport = {
    id,
    path: toPosix(dirPath),
    ok: false,
    errorCount: 1,
    warningCount: 0,
    checks: [{ code, severity: "error", message }],
  };
  return buildAuditRow(report, null, null);
}

function auditDirectory(dirPath: string, options: ValidationOptions): AuditRow {
  const absDir = path.resolve(dirPath);
  const relDir = formatDisplayPath(absDir);
  const id = inferJurisdictionId(absDir);

  const summaryRes = readJsonStrict<BudgetSummaryInput>(
    path.join(absDir, "summary.json"),
  );
  const sankeyRes = readJsonStrict<BudgetSankeyInput>(
    path.join(absDir, "sankey.json"),
  );

  const loadErrors: ValidationCheck[] = [];
  if (summaryRes.error) {
    loadErrors.push({
      code: "file_load_error",
      severity: "error",
      message: summaryRes.error,
    });
  }
  if (sankeyRes.error) {
    loadErrors.push({
      code: "file_load_error",
      severity: "error",
      message: sankeyRes.error,
    });
  }

  if (loadErrors.length > 0 || !summaryRes.data || !sankeyRes.data) {
    const report: ValidationReport = {
      id,
      path: relDir,
      ok: false,
      errorCount: loadErrors.length,
      warningCount: 0,
      checks: loadErrors,
    };
    return buildAuditRow(report, summaryRes.data, sankeyRes.data);
  }

  const report = validateJurisdictionBudget(
    id,
    relDir,
    summaryRes.data,
    sankeyRes.data,
    options,
  );
  return buildAuditRow(report, summaryRes.data, sankeyRes.data);
}

function discoverBudgetDirsUnder(rootDir: string): string[] {
  const results: string[] = [];

  function walk(current: string): void {
    const entries = fs.readdirSync(current, { withFileTypes: true });
    const hasSummary = entries.some(
      (e) => e.isFile() && e.name === "summary.json",
    );
    const hasSankey = entries.some(
      (e) => e.isFile() && e.name === "sankey.json",
    );

    if (hasSummary || hasSankey) {
      results.push(current);
      return;
    }

    const subdirs = entries
      .filter((e) => e.isDirectory() && !e.name.startsWith("."))
      .map((e) => e.name)
      .sort();

    for (const name of subdirs) {
      walk(path.join(current, name));
    }
  }

  walk(rootDir);
  return results;
}

export function runAudit(params: {
  strict?: boolean;
  targets?: string[];
  failOnWarn?: boolean;
}): AuditResult {
  const options: ValidationOptions = params.strict ? { strict: true } : {};
  const rows: AuditRow[] = [];

  if (params.targets && params.targets.length > 0) {
    const seen = new Set<string>();
    for (const rawTarget of params.targets) {
      const absTarget = path.resolve(rawTarget);
      if (!fs.existsSync(absTarget)) {
        rows.push(
          makeErrorRow(
            rawTarget,
            rawTarget,
            "target_not_found",
            `Target path does not exist: ${rawTarget}`,
          ),
        );
        continue;
      }

      const stat = fs.statSync(absTarget);
      if (!stat.isDirectory()) {
        rows.push(
          makeErrorRow(
            rawTarget,
            rawTarget,
            "target_not_directory",
            `Target path must be a directory: ${rawTarget}`,
          ),
        );
        continue;
      }

      const dirs = discoverBudgetDirsUnder(absTarget);
      if (dirs.length === 0) {
        rows.push(
          makeErrorRow(
            inferJurisdictionId(absTarget),
            path.relative(process.cwd(), absTarget) || rawTarget,
            "no_budgets_found",
            `No summary.json / sankey.json found under ${rawTarget}`,
          ),
        );
        continue;
      }

      for (const dir of dirs) {
        if (seen.has(dir)) continue;
        seen.add(dir);
        rows.push(auditDirectory(dir, options));
      }
    }
  } else {
    clearBudgetCache();
    const reports = validateAllJurisdictions(options);
    const auditedPaths = new Set<string>();

    for (const report of reports) {
      const absDir = path.resolve(report.path);
      auditedPaths.add(absDir);
      const summary = readJsonStrict<BudgetSummaryInput>(
        path.join(absDir, "summary.json"),
      ).data;
      const sankey = readJsonStrict<BudgetSankeyInput>(
        path.join(absDir, "sankey.json"),
      ).data;
      rows.push(buildAuditRow(report, summary, sankey));
    }

    // Also surface any incomplete or malformed budget folders under data/provincial or data/municipal
    for (const sub of ["provincial", "municipal"]) {
      const root = path.join(process.cwd(), "data", sub);
      if (!fs.existsSync(root)) continue;
      for (const dir of discoverBudgetDirsUnder(root)) {
        const absDir = path.resolve(dir);
        if (!auditedPaths.has(absDir)) {
          rows.push(auditDirectory(absDir, options));
        }
      }
    }
  }

  rows.sort((a, b) => a.id.localeCompare(b.id));

  let pass = 0;
  let warn = 0;
  let error = 0;
  let passingCount = 0;
  let warningOnlyCount = 0;
  let failedCount = 0;

  for (const row of rows) {
    pass += row.passCount;
    warn += row.warnCount;
    error += row.errorCount;
    if (!row.ok) {
      failedCount += 1;
    } else if (row.warnCount > 0) {
      warningOnlyCount += 1;
    } else {
      passingCount += 1;
    }
  }

  const ok =
    failedCount === 0 && (!params.failOnWarn || warningOnlyCount === 0);

  return {
    mode: params.strict ? "strict" : "default",
    ok,
    jurisdictionCount: rows.length,
    passingCount,
    warningOnlyCount,
    failedCount,
    totalChecks: { pass, warn, error },
    jurisdictions: rows,
  };
}

interface Palette {
  bold: (s: string) => string;
  dim: (s: string) => string;
  green: (s: string) => string;
  yellow: (s: string) => string;
  red: (s: string) => string;
  cyan: (s: string) => string;
}

function createPalette(useColor: boolean): Palette {
  if (!useColor) {
    const id = (s: string) => s;
    return { bold: id, dim: id, green: id, yellow: id, red: id, cyan: id };
  }
  return {
    bold: (s) => `\x1b[1m${s}\x1b[0m`,
    dim: (s) => `\x1b[2m${s}\x1b[0m`,
    green: (s) => `\x1b[32m${s}\x1b[0m`,
    yellow: (s) => `\x1b[33m${s}\x1b[0m`,
    red: (s) => `\x1b[31m${s}\x1b[0m`,
    cyan: (s) => `\x1b[36m${s}\x1b[0m`,
  };
}

function fmtMoney(value: number | null, signed = false): string {
  if (value === null) return "—";
  const formatted = formatBillions(value);
  if (signed && value > 0) return `+${formatted}`;
  return formatted;
}

function fmtDrift(pct: number | null): string {
  if (pct === null) return "—";
  return `${pct.toFixed(2)}%`;
}

function padCell(text: string, width: number, align: "left" | "right"): string {
  return align === "right"
    ? text.padStart(width, " ")
    : text.padEnd(width, " ");
}

function renderReportTable(
  result: AuditResult,
  useColor: boolean,
  verbose: boolean,
): string {
  const c = createPalette(useColor);
  const lines: string[] = [];

  lines.push(
    c.bold(
      `CanadaSpends Budget Accounting Audit (${result.mode.toUpperCase()} mode)`,
    ),
  );
  lines.push("");

  if (result.jurisdictions.length === 0) {
    lines.push(c.yellow("No jurisdiction budget datasets found."));
    return lines.join("\n");
  }

  interface ColumnDef {
    header: string;
    align: "left" | "right";
    rawValue: (row: AuditRow) => string;
    colorize?: (padded: string, row: AuditRow) => string;
  }

  const columns: ColumnDef[] = [
    { header: "Jurisdiction", align: "left", rawValue: (r) => r.id },
    { header: "FY", align: "left", rawValue: (r) => r.financialYear },
    {
      header: "Spending",
      align: "right",
      rawValue: (r) => fmtMoney(r.spendingBillions),
    },
    {
      header: "Revenue",
      align: "right",
      rawValue: (r) => fmtMoney(r.revenueBillions),
    },
    {
      header: "Balance",
      align: "right",
      rawValue: (r) => fmtMoney(r.surplusDeficitBillions, true),
      colorize: (s, r) => {
        if (r.surplusDeficitBillions === null) return c.dim(s);
        return r.surplusDeficitBillions >= 0 ? c.green(s) : c.yellow(s);
      },
    },
    {
      header: "Spnd%",
      align: "right",
      rawValue: (r) => fmtDrift(r.spendingTreeDriftPct),
      colorize: (s, r) => colorDrift(s, r.spendingTreeDriftPct, result.mode, c),
    },
    {
      header: "Rev%",
      align: "right",
      rawValue: (r) => fmtDrift(r.revenueTreeDriftPct),
      colorize: (s, r) => colorDrift(s, r.revenueTreeDriftPct, result.mode, c),
    },
    {
      header: "Sum%",
      align: "right",
      rawValue: (r) => fmtDrift(r.summaryDriftPct),
      colorize: (s, r) => colorDrift(s, r.summaryDriftPct, result.mode, c),
    },
    {
      header: "Min%",
      align: "right",
      rawValue: (r) => fmtDrift(r.ministriesDriftPct),
      colorize: (s, r) => colorDrift(s, r.ministriesDriftPct, result.mode, c),
    },
    {
      header: "P/W/E",
      align: "right",
      rawValue: (r) => `${r.passCount}/${r.warnCount}/${r.errorCount}`,
    },
    {
      header: "Status",
      align: "left",
      rawValue: (r) => (!r.ok ? "FAIL" : r.warnCount > 0 ? "WARN" : "PASS"),
      colorize: (s, r) =>
        !r.ok
          ? c.red(c.bold(s))
          : r.warnCount > 0
            ? c.yellow(c.bold(s))
            : c.green(c.bold(s)),
    },
  ];

  const widths = columns.map((col) =>
    Math.max(
      col.header.length,
      ...result.jurisdictions.map((r) => col.rawValue(r).length),
    ),
  );

  const headerLine = columns
    .map((col, idx) => padCell(col.header, widths[idx], col.align))
    .join("  ");
  const dividerLine = widths.map((w) => "-".repeat(w)).join("  ");

  lines.push(c.bold(headerLine));
  lines.push(c.dim(dividerLine));

  for (const row of result.jurisdictions) {
    const rendered = columns
      .map((col, idx) => {
        const padded = padCell(col.rawValue(row), widths[idx], col.align);
        return col.colorize ? col.colorize(padded, row) : padded;
      })
      .join("  ");
    lines.push(rendered);
  }

  lines.push(c.dim(dividerLine));

  const detailRows = result.jurisdictions.filter(
    (r) => verbose || r.errorCount > 0 || r.warnCount > 0,
  );
  if (detailRows.length > 0) {
    lines.push("");
    lines.push(c.bold(verbose ? "Check Details:" : "Warnings & Errors:"));
    for (const row of detailRows) {
      lines.push(`  ${c.cyan(row.id)} ${c.dim(`(${row.path})`)}`);
      for (const check of row.report.checks) {
        if (!verbose && check.severity === "pass") continue;
        const badge =
          check.severity === "error"
            ? c.red("[ERROR]")
            : check.severity === "warn"
              ? c.yellow("[WARN] ")
              : c.green("[PASS] ");
        lines.push(`    ${badge} ${check.code}: ${check.message}`);
      }
    }
  }

  lines.push("");
  const summaryParts = [
    `${result.jurisdictionCount} jurisdiction(s)`,
    c.green(`${result.passingCount} pass`),
    result.warningOnlyCount > 0
      ? c.yellow(`${result.warningOnlyCount} warn`)
      : `${result.warningOnlyCount} warn`,
    result.failedCount > 0
      ? c.red(`${result.failedCount} fail`)
      : `${result.failedCount} fail`,
  ];
  const checkParts = [
    `${result.totalChecks.pass} pass`,
    `${result.totalChecks.warn} warn`,
    `${result.totalChecks.error} error`,
  ];
  lines.push(
    `Summary: ${summaryParts.join(" | ")} | Checks: ${checkParts.join(", ")}`,
  );

  return lines.join("\n");
}

function colorDrift(
  padded: string,
  pct: number | null,
  mode: "strict" | "default",
  c: Palette,
): string {
  if (pct === null) return c.dim(padded);
  const warnTol = mode === "strict" ? 0.25 : 0.5;
  const errTol = mode === "strict" ? 0.5 : 2.0;
  if (pct > errTol) return c.red(padded);
  if (pct > warnTol) return c.yellow(padded);
  return c.green(padded);
}

function main(): void {
  let args: CliArgs;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`Error: ${message}`);
    printUsage();
    process.exit(2);
  }

  if (args.help) {
    printUsage();
    process.exit(0);
  }

  const result = runAudit({
    strict: args.strict,
    targets: args.targets,
    failOnWarn: args.failOnWarn,
  });

  if (args.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    const useColor =
      Boolean(process.stdout.isTTY) && !process.env.NO_COLOR && !args.noColor;
    console.log(renderReportTable(result, useColor, args.verbose));
  }

  if (!result.ok) {
    process.exit(1);
  }
}

const isDirectRun =
  typeof process.argv[1] === "string" &&
  path
    .resolve(process.argv[1])
    .endsWith(path.join("scripts", "ingest", "audit.ts"));

if (isDirectRun) {
  main();
}
