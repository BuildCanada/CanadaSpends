"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  Download,
  ExternalLink as ExternalLinkIcon,
  RefreshCw,
} from "lucide-react";
import {
  AnomalyCategory,
  AnomalySeverity,
  ContentLeadBrief,
  SpendingAnomaly,
} from "@/lib/anomalies/types";
import { JurisdictionLevel } from "@/lib/budgets/schema";
import { BASE_URL } from "@/lib/constants";
import { cn, localizedPath } from "@/lib/utils";
import { Button } from "@/components/button";

interface LeadsDashboardProps {
  initialLeads: SpendingAnomaly[];
  auditLeads: SpendingAnomaly[];
  jurisdictionsAnalyzed: number;
  generatedAt: string;
  lang: string;
}

const CATEGORY_LABELS: Record<AnomalyCategory, string> = {
  yoy_total_spending_jump: "YoY Total Spending",
  yoy_department_surge: "YoY Department Surge",
  per_capita_peer_outlier: "Per-Capita Outlier",
  debt_service_burden: "Debt-Service Burden",
  deficit_pressure: "Deficit Pressure",
  property_tax_outlier: "Property Tax Outlier",
  data_reconciliation_drift: "Data Reconciliation Drift",
  granular_large_award: "Federal Large Award",
  granular_vendor_concentration: "Federal Vendor Concentration",
};

const SEVERITY_STYLES: Record<AnomalySeverity, string> = {
  high: "bg-auburn-100 text-auburn-900 border-auburn-300",
  medium: "bg-copper-100 text-copper-900 border-copper-300",
  low: "bg-steel-100 text-charcoal-800 border-steel-300",
};

const SEVERITY_ORDER: Record<AnomalySeverity, number> = {
  high: 3,
  medium: 2,
  low: 1,
};

function isGranularCategory(category: AnomalyCategory): boolean {
  return (
    category === "granular_large_award" ||
    category === "granular_vendor_concentration"
  );
}

function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function buildClientMarkdown(brief: ContentLeadBrief): string {
  const lines: string[] = [
    "# Canada Spends — Spending Anomaly & Content Lead Brief",
    "",
    `Generated: ${brief.generatedAt} | Jurisdictions analyzed: ${brief.jurisdictionsAnalyzed} | Leads: ${brief.totalLeads} (${brief.macroLeadsCount} macro, ${brief.granularLeadsCount} granular)`,
    "",
  ];

  brief.leads.forEach((lead, idx) => {
    const csUrl = lead.webPath.startsWith("http")
      ? lead.webPath
      : `${BASE_URL}${lead.webPath}`;
    const deltaStr =
      lead.deltaPct !== undefined
        ? ` (${lead.deltaPct > 0 ? "+" : ""}${lead.deltaPct.toFixed(1)}%)`
        : "";
    lines.push(
      `## ${idx + 1}. [${lead.severity.toUpperCase()}] ${lead.headline}`,
    );
    lines.push("");
    lines.push(
      `- **Jurisdiction:** ${lead.jurisdictionName} (${lead.level}, FY ${lead.financialYear}) | **Category:** ${CATEGORY_LABELS[lead.category] ?? lead.category} | **Score:** ${lead.score}`,
    );
    lines.push(
      `- **Metric:** ${lead.metricFormatted}${lead.baselineFormatted ? ` vs ${lead.baselineFormatted}` : ""}${deltaStr}`,
    );
    lines.push(`- **Summary:** ${lead.summary}`);
    lines.push(`- **Content angle:** ${lead.contentAngle}`);
    lines.push(`- **Caveat:** ${lead.caveat}`);
    const cites = lead.citations.map((c) => {
      const tag = c.recordId ? ` [Record #${c.recordId}]` : "";
      return `[${c.label}](${c.url})${tag}`;
    });
    if (!lead.citations.some((c) => c.url === csUrl)) {
      cites.push(`[Canada Spends page](${csUrl})`);
    }
    lines.push(`- **Sources:** ${cites.join(" · ")}`);
    lines.push("");
  });

  return `${lines.join("\n")}\n`;
}

function triggerDownload(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function LeadsDashboard({
  initialLeads,
  auditLeads,
  jurisdictionsAnalyzed,
  generatedAt,
  lang,
}: LeadsDashboardProps) {
  const [levelFilter, setLevelFilter] = useState<"all" | JurisdictionLevel>(
    "all",
  );
  const [severityFilter, setSeverityFilter] = useState<"all" | AnomalySeverity>(
    "all",
  );
  const [categoryFilter, setCategoryFilter] = useState<"all" | AnomalyCategory>(
    "all",
  );
  const [includeAudit, setIncludeAudit] = useState(false);

  const [granularLeads, setGranularLeads] = useState<SpendingAnomaly[]>([]);
  const [granularStatus, setGranularStatus] = useState<
    "idle" | "loading" | "loaded" | "error"
  >("idle");
  const [granularNote, setGranularNote] = useState<string | null>(null);
  const [showApiDrawer, setShowApiDrawer] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const allLeads = useMemo(() => {
    const map = new Map<string, SpendingAnomaly>();
    for (const l of initialLeads) map.set(l.id, l);
    if (includeAudit) {
      for (const l of auditLeads) map.set(l.id, l);
    }
    for (const l of granularLeads) map.set(l.id, l);

    return [...map.values()].sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (SEVERITY_ORDER[b.severity] !== SEVERITY_ORDER[a.severity]) {
        return SEVERITY_ORDER[b.severity] - SEVERITY_ORDER[a.severity];
      }
      return a.id.localeCompare(b.id);
    });
  }, [initialLeads, auditLeads, includeAudit, granularLeads]);

  const availableCategories = useMemo(() => {
    const present = new Set<AnomalyCategory>(allLeads.map((l) => l.category));
    return (Object.keys(CATEGORY_LABELS) as AnomalyCategory[]).filter((cat) =>
      present.has(cat),
    );
  }, [allLeads]);

  const filteredLeads = useMemo(() => {
    return allLeads.filter((lead) => {
      if (levelFilter !== "all" && lead.level !== levelFilter) return false;
      if (severityFilter !== "all" && lead.severity !== severityFilter) {
        return false;
      }
      if (categoryFilter !== "all" && lead.category !== categoryFilter) {
        return false;
      }
      return true;
    });
  }, [allLeads, levelFilter, severityFilter, categoryFilter]);

  const severityCounts = useMemo(() => {
    let high = 0;
    let medium = 0;
    let low = 0;
    for (const l of filteredLeads) {
      if (l.severity === "high") high++;
      else if (l.severity === "medium") medium++;
      else low++;
    }
    return { high, medium, low };
  }, [filteredLeads]);

  const handleLoadGranular = async () => {
    setGranularStatus("loading");
    setGranularNote(null);
    try {
      const response = await fetch(
        "/api/v1/anomalies?includeGranular=true&limit=60",
      );
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const payload = (await response.json()) as {
        leads?: SpendingAnomaly[];
        anomalies?: SpendingAnomaly[];
        data?: { leads?: SpendingAnomaly[] };
      };
      const returned =
        payload.leads ?? payload.data?.leads ?? payload.anomalies ?? [];
      const liveGranular = returned.filter((l) =>
        isGranularCategory(l.category),
      );

      setGranularLeads(liveGranular);
      setGranularStatus("loaded");
      setGranularNote(
        liveGranular.length > 0
          ? `Loaded ${liveGranular.length} live federal contract & grant leads.`
          : "Connected to API, but no new live federal leads matched.",
      );
    } catch {
      setGranularStatus("error");
      setGranularNote(
        "Live federal contract API unavailable here. Run npx tsx scripts/anomalies/report.ts --granular locally.",
      );
    }
  };

  const buildBriefForExport = (): ContentLeadBrief => {
    const granularCount = filteredLeads.filter((l) =>
      isGranularCategory(l.category),
    ).length;
    return {
      generatedAt,
      totalLeads: filteredLeads.length,
      macroLeadsCount: filteredLeads.length - granularCount,
      granularLeadsCount: granularCount,
      jurisdictionsAnalyzed,
      leads: filteredLeads,
    };
  };

  const handleDownloadMarkdown = () => {
    const brief = buildBriefForExport();
    triggerDownload(
      buildClientMarkdown(brief),
      "canada-spends-leads.md",
      "text/markdown;charset=utf-8;",
    );
  };

  const handleDownloadJson = () => {
    const brief = buildBriefForExport();
    triggerDownload(
      `${JSON.stringify(brief, null, 2)}\n`,
      "canada-spends-leads.json",
      "application/json;charset=utf-8;",
    );
  };

  const handleDownloadCsv = () => {
    const cols = [
      "ID",
      "Severity",
      "Score",
      "Level",
      "Jurisdiction",
      "FY",
      "Category",
      "Headline",
      "Metric",
      "Baseline",
      "Delta (%)",
      "Content Angle",
      "Caveat",
      "Primary Source",
      "Canada Spends Path",
    ];
    const rows = filteredLeads.map((l) => [
      l.id,
      l.severity,
      l.score,
      l.level,
      l.jurisdictionName,
      l.financialYear,
      l.category,
      l.headline,
      l.metricFormatted,
      l.baselineFormatted ?? "",
      l.deltaPct ?? "",
      l.contentAngle,
      l.caveat,
      l.citations[0]?.url ?? "",
      l.webPath,
    ]);
    const csv = [
      cols.map(escapeCsvCell).join(","),
      ...rows.map((r) => r.map(escapeCsvCell).join(",")),
    ].join("\n");
    triggerDownload(
      `${csv}\n`,
      "canada-spends-leads.csv",
      "text/csv;charset=utf-8;",
    );
  };

  const handleCopySnippet = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const resetFilters = () => {
    setLevelFilter("all");
    setSeverityFilter("all");
    setCategoryFilter("all");
  };

  const apiSnippets = [
    {
      key: "anomalies",
      title: "Anomalies & Content Briefs API",
      code: `curl -s "${BASE_URL}/api/v1/anomalies?includeGranular=true&limit=20"`,
    },
    {
      key: "compare",
      title: "Jurisdictions & Peer Comparison API",
      code: `curl -s "${BASE_URL}/api/v1/jurisdictions?level=provincial&latest=true"`,
    },
    {
      key: "cli",
      title: "CLI Report & MCP Server",
      code: `npx tsx scripts/anomalies/report.ts --granular --format markdown --limit 15`,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Action & export strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            onClick={handleLoadGranular}
            disabled={granularStatus === "loading"}
            className="cursor-pointer"
          >
            <RefreshCw
              className={cn(
                "h-4 w-4",
                granularStatus === "loading" && "animate-spin",
              )}
            />
            {granularStatus === "loading"
              ? "Loading Federal Contracts…"
              : granularLeads.length > 0
                ? "Refresh Federal Contract Leads"
                : "Load Live Federal Contract Leads"}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setShowApiDrawer((prev) => !prev)}
            className="bg-popover border-border hover:bg-linen-200/50 cursor-pointer"
          >
            <Code2 className="h-4 w-4" />
            API &amp; MCP Quick-Start
            {showApiDrawer ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-mono text-charcoal-600 mr-1">
            Export brief:
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={handleDownloadMarkdown}
            className="bg-popover border-border hover:bg-linen-200/50 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            Markdown
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={handleDownloadCsv}
            className="bg-popover border-border hover:bg-linen-200/50 cursor-pointer"
          >
            CSV
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={handleDownloadJson}
            className="bg-popover border-border hover:bg-linen-200/50 cursor-pointer"
          >
            JSON
          </Button>
        </div>
      </div>

      {granularNote && (
        <div
          className={cn(
            "rounded-lg border px-4 py-2.5 text-sm",
            granularStatus === "error"
              ? "bg-auburn-50 border-auburn-200 text-auburn-900"
              : "bg-pine-50 border-pine-200 text-pine-900",
          )}
        >
          {granularNote}
        </div>
      )}

      {/* Collapsible API & MCP Quick-Start drawer */}
      {showApiDrawer && (
        <div className="rounded-xl border border-border bg-popover p-5 space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-display text-lg font-bold text-foreground">
              API &amp; MCP Quick-Start
            </h2>
            <span className="text-xs font-mono text-charcoal-600">
              MCP endpoint: POST /api/mcp (JSON-RPC 2.0)
            </span>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            {apiSnippets.map((item) => (
              <div
                key={item.key}
                className="rounded-lg border border-border/80 bg-background p-3 flex flex-col justify-between gap-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-display font-semibold text-charcoal-800">
                    {item.title}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopySnippet(item.key, item.code)}
                    className="inline-flex items-center gap-1 text-xs text-primary hover:underline cursor-pointer"
                  >
                    {copiedKey === item.key ? (
                      <>
                        <Check className="h-3 w-3 text-pine-700" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        Copy
                      </>
                    )}
                  </button>
                </div>
                <pre className="text-xs font-mono text-charcoal-900 overflow-x-auto whitespace-pre-wrap break-all bg-linen-100/80 rounded p-2 border border-border/50">
                  {item.code}
                </pre>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Filters bar */}
      <div className="rounded-xl border border-border bg-popover p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-4">
          {/* Level pills */}
          <div className="flex flex-wrap items-center gap-1.5">
            {(["all", "federal", "provincial", "municipal"] as const).map(
              (lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => setLevelFilter(lvl)}
                  className={cn(
                    "rounded-md px-3 py-1 text-xs sm:text-sm font-medium capitalize border transition-colors cursor-pointer",
                    levelFilter === lvl
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-background text-charcoal-800 border-border hover:bg-linen-200/60",
                  )}
                >
                  {lvl === "all" ? "All Levels" : lvl}
                </button>
              ),
            )}
          </div>

          {/* Severity pills */}
          <div className="flex flex-wrap items-center gap-1.5">
            {(["all", "high", "medium", "low"] as const).map((sev) => (
              <button
                key={sev}
                type="button"
                onClick={() => setSeverityFilter(sev)}
                className={cn(
                  "rounded-md px-2.5 py-1 text-xs font-mono uppercase border transition-colors cursor-pointer",
                  severityFilter === sev
                    ? "bg-charcoal-1000 text-linen-50 border-charcoal-1000"
                    : "bg-background text-charcoal-700 border-border hover:bg-linen-200/60",
                )}
              >
                {sev === "all" ? "All Severity" : sev}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-border/60">
          <div className="flex flex-wrap items-center gap-4">
            <select
              aria-label="Filter by anomaly category"
              value={categoryFilter}
              onChange={(e) =>
                setCategoryFilter(e.target.value as "all" | AnomalyCategory)
              }
              className="h-8 rounded-md border border-border bg-background px-2.5 text-sm text-foreground"
            >
              <option value="all">All categories</option>
              {availableCategories.map((cat) => (
                <option key={cat} value={cat}>
                  {CATEGORY_LABELS[cat]}
                </option>
              ))}
            </select>

            {auditLeads.length > 0 && (
              <label className="inline-flex items-center gap-2 text-sm text-charcoal-800 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeAudit}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setIncludeAudit(checked);
                    if (
                      !checked &&
                      categoryFilter === "data_reconciliation_drift"
                    ) {
                      setCategoryFilter("all");
                    }
                  }}
                  className="rounded border-border text-primary focus:ring-primary"
                />
                <span>Include data QA drift ({auditLeads.length})</span>
              </label>
            )}
          </div>

          <div className="text-xs font-mono text-charcoal-700">
            <strong>{filteredLeads.length}</strong> leads ({severityCounts.high}{" "}
            high · {severityCounts.medium} med · {severityCounts.low} low) ·{" "}
            {jurisdictionsAnalyzed} budgets tracked
          </div>
        </div>
      </div>

      {/* Lead cards */}
      {filteredLeads.length === 0 ? (
        <div className="rounded-xl border border-border bg-popover p-8 text-center space-y-3">
          <p className="text-charcoal-800">No leads match these filters.</p>
          <Button variant="outline" size="sm" onClick={resetFilters}>
            Reset filters
          </Button>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredLeads.map((lead) => {
            const isExternalPath = lead.webPath.startsWith("http");
            return (
              <article
                key={lead.id}
                className="rounded-xl border border-border bg-popover p-5 sm:p-6 transition-shadow hover:shadow-sm"
              >
                {/* Top metadata row */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span
                      className={cn(
                        "inline-flex items-center rounded border px-2 py-0.5 font-mono font-semibold uppercase",
                        SEVERITY_STYLES[lead.severity],
                      )}
                    >
                      {lead.severity}
                    </span>
                    <span className="inline-flex items-center rounded border border-border bg-background px-2 py-0.5 font-medium text-charcoal-800">
                      {CATEGORY_LABELS[lead.category] ?? lead.category}
                    </span>
                    <span className="font-mono text-charcoal-600">
                      {lead.jurisdictionName} · FY {lead.financialYear}
                    </span>
                  </div>
                  <span className="font-mono text-xs text-charcoal-500 tabular-nums">
                    Score {lead.score.toFixed(1)}
                  </span>
                </div>

                {/* Headline */}
                <h2 className="mt-2.5 font-display text-xl font-bold text-foreground leading-snug">
                  {lead.headline}
                </h2>

                {/* Metric vs baseline strip */}
                <div className="mt-3 flex flex-wrap items-baseline gap-x-6 gap-y-1.5 rounded-lg border border-border/70 bg-background/80 px-4 py-2.5">
                  <div>
                    <span className="text-xs font-mono uppercase text-charcoal-600 mr-2">
                      Metric
                    </span>
                    <span className="font-mono text-lg font-bold text-foreground tabular-nums">
                      {lead.metricFormatted}
                    </span>
                  </div>
                  {lead.baselineFormatted && (
                    <div className="text-sm text-charcoal-700 font-mono">
                      <span className="text-xs uppercase text-charcoal-500 mr-1.5">
                        Baseline
                      </span>
                      {lead.baselineFormatted}
                    </div>
                  )}
                  {lead.deltaPct !== undefined && (
                    <span
                      className={cn(
                        "font-mono text-xs font-semibold tabular-nums rounded px-2 py-0.5",
                        lead.category === "deficit_pressure" ||
                          lead.category === "debt_service_burden" ||
                          lead.category === "data_reconciliation_drift" ||
                          lead.deltaPct >= 0
                          ? "bg-auburn-50 text-auburn-900"
                          : "bg-pine-50 text-pine-800",
                      )}
                    >
                      {lead.deltaPct > 0 ? "+" : ""}
                      {lead.deltaPct.toFixed(1)}%
                    </span>
                  )}
                </div>

                {/* Summary */}
                <p className="mt-3 text-base text-charcoal-900 leading-relaxed">
                  {lead.summary}
                </p>

                {/* Editorial angle + Caveat */}
                <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
                  <div className="rounded-lg border border-border/60 bg-linen-100/75 p-3.5">
                    <div className="font-display text-xs font-semibold uppercase tracking-wide text-charcoal-700 mb-1">
                      Editorial Angle
                    </div>
                    <p className="text-charcoal-900 leading-relaxed">
                      {lead.contentAngle}
                    </p>
                  </div>
                  <div className="rounded-lg border border-border/60 bg-steel-50 p-3.5">
                    <div className="font-display text-xs font-semibold uppercase tracking-wide text-charcoal-700 mb-1">
                      Caveat
                    </div>
                    <p className="text-charcoal-800 leading-relaxed">
                      {lead.caveat}
                    </p>
                  </div>
                </div>

                {/* Sources & Canada Spends link */}
                <div className="mt-4 pt-3 border-t border-border/60 flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                    {lead.citations.map((cite, idx) => (
                      <a
                        key={`${cite.url}-${idx}`}
                        href={cite.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-link hover:text-link-hover underline"
                      >
                        <span>{cite.label}</span>
                        {cite.recordId && (
                          <span className="font-mono text-xs text-charcoal-600 no-underline">
                            (#{cite.recordId})
                          </span>
                        )}
                        <ExternalLinkIcon className="h-3 w-3 shrink-0" />
                      </a>
                    ))}
                  </div>

                  {!isExternalPath && (
                    <Link
                      href={localizedPath(lead.webPath, lang)}
                      className="inline-flex items-center gap-1 font-medium text-primary hover:text-auburn-900 hover:underline shrink-0"
                    >
                      {isGranularCategory(lead.category)
                        ? "Inspect federal record"
                        : "Inspect Sankey"}
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
