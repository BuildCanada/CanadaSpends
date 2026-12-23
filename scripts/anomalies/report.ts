import fs from "fs";
import path from "path";
import { formatLeadsMarkdown, generateContentBriefs } from "@/lib/anomalies";
import { AnomalySeverity } from "@/lib/anomalies/types";
import { JurisdictionLevel } from "@/lib/budgets/schema";

interface CliOptions {
  granular: boolean;
  audit: boolean;
  format: "markdown" | "json";
  level?: JurisdictionLevel;
  severity?: AnomalySeverity;
  limit?: number;
  out?: string;
  help: boolean;
}

const VALID_LEVELS = new Set<JurisdictionLevel>([
  "federal",
  "provincial",
  "municipal",
]);
const VALID_SEVERITIES = new Set<AnomalySeverity>(["high", "medium", "low"]);

function printHelp(): void {
  console.log(`Usage: npx tsx scripts/anomalies/report.ts [options]

Options:
  --granular                  Include live federal contract/grant leads from Typesense
  --audit                     Include internal summary.json vs sankey.json drift checks
  --format <markdown|json>    Output format (default: markdown)
  --level <level>             Filter by level: federal | provincial | municipal
  --severity <severity>       Filter by severity: high | medium | low
  --limit <n>                 Maximum number of leads to output
  --out <path>                Write output to a file instead of stdout
  -h, --help                  Show this help text`);
}

function parseArgs(argv: string[]): CliOptions {
  const opts: CliOptions = {
    granular: false,
    audit: false,
    format: "markdown",
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      opts.help = true;
      return opts;
    }
    if (arg === "--granular") {
      opts.granular = true;
      continue;
    }
    if (arg === "--audit") {
      opts.audit = true;
      continue;
    }
    if (arg === "--format") {
      const value = argv[++i];
      if (value !== "markdown" && value !== "json") {
        throw new Error(
          `Invalid --format "${value}". Use "markdown" or "json".`,
        );
      }
      opts.format = value;
      continue;
    }
    if (arg === "--level") {
      const value = argv[++i] as JurisdictionLevel;
      if (!VALID_LEVELS.has(value)) {
        throw new Error(
          `Invalid --level "${value}". Use federal, provincial, or municipal.`,
        );
      }
      opts.level = value;
      continue;
    }
    if (arg === "--severity") {
      const value = argv[++i] as AnomalySeverity;
      if (!VALID_SEVERITIES.has(value)) {
        throw new Error(
          `Invalid --severity "${value}". Use high, medium, or low.`,
        );
      }
      opts.severity = value;
      continue;
    }
    if (arg === "--limit") {
      const raw = argv[++i];
      const parsed = Number.parseInt(raw, 10);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        throw new Error(
          `Invalid --limit "${raw}". Provide a positive integer.`,
        );
      }
      opts.limit = parsed;
      continue;
    }
    if (arg === "--out") {
      const value = argv[++i];
      if (!value) throw new Error("Missing path after --out.");
      opts.out = value;
      continue;
    }
    throw new Error(`Unknown option "${arg}". Run with --help for usage.`);
  }

  return opts;
}

async function main(): Promise<void> {
  let opts: CliOptions;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }

  if (opts.help) {
    printHelp();
    return;
  }

  const brief = await generateContentBriefs({
    includeGranular: opts.granular,
    includeDataAudit: opts.audit,
    level: opts.level,
    severity: opts.severity,
    limit: opts.limit,
  });

  const output =
    opts.format === "json"
      ? `${JSON.stringify(brief, null, 2)}\n`
      : formatLeadsMarkdown(brief);

  if (opts.out) {
    const outPath = path.resolve(process.cwd(), opts.out);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, output, "utf8");
    console.error(
      `Wrote ${brief.totalLeads} lead(s) (${opts.format}) to ${outPath}`,
    );
  } else {
    process.stdout.write(output);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
