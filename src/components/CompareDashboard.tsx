"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  Check,
  Copy,
  Download,
} from "lucide-react";
import { NormalizedJurisdiction, formatBillions } from "@/lib/budgets/schema";
import { cn, localizedPath } from "@/lib/utils";
import { Button } from "@/components/button";

type CompareScope = "provincial" | "municipal";

type MetricKey =
  | "perCapitaSpendingCad"
  | "spendingBillions"
  | "surplusDeficitBillions"
  | "debtInterestShareOfRevenuePct"
  | "propertyTaxPerCapitaCad";

type SortColumn =
  | "name"
  | "spendingBillions"
  | "revenueBillions"
  | "surplusDeficitBillions"
  | "perCapitaSpendingCad"
  | "debtInterestShareOfRevenuePct"
  | "netDebtPerCapitaCad"
  | "propertyTaxPerCapitaCad"
  | "totalEmployees";

interface CompareDashboardProps {
  jurisdictions: NormalizedJurisdiction[];
  lang: string;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

function formatCad(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  const sign = value < 0 ? "-" : "";
  return `${sign}$${Math.abs(Math.round(value)).toLocaleString("en-CA")}`;
}

function formatBalance(value: number): string {
  const sign = value > 0 ? "+" : "";
  return `${sign}${formatBillions(value)}`;
}

function formatPct(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  return `${value.toFixed(1)}%`;
}

function formatDeltaPct(a: number | null, b: number | null): string {
  if (a === null || b === null || a === 0) return "—";
  const pct = ((b - a) / Math.abs(a)) * 100;
  const sign = pct > 0 ? "+" : "";
  return `${sign}${pct.toFixed(1)}%`;
}

function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function CompareDashboard({
  jurisdictions,
  lang,
}: CompareDashboardProps) {
  const provinces = useMemo(
    () => jurisdictions.filter((j) => j.level === "provincial"),
    [jurisdictions],
  );
  const municipalities = useMemo(
    () => jurisdictions.filter((j) => j.level === "municipal"),
    [jurisdictions],
  );
  const federal = useMemo(
    () => jurisdictions.find((j) => j.level === "federal") ?? null,
    [jurisdictions],
  );

  const [scope, setScope] = useState<CompareScope>("provincial");
  const [chartMetric, setChartMetric] = useState<MetricKey>(
    "perCapitaSpendingCad",
  );
  const [sortCol, setSortCol] = useState<SortColumn>("perCapitaSpendingCad");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [copiedApi, setCopiedApi] = useState(false);

  const activeList = scope === "provincial" ? provinces : municipalities;

  const [pairByScope, setPairByScope] = useState<
    Record<CompareScope, [string, string]>
  >({
    provincial: [
      provinces[0]?.id ?? "",
      provinces[1]?.id ?? provinces[0]?.id ?? "",
    ],
    municipal: [
      municipalities[0]?.id ?? "",
      municipalities[1]?.id ?? municipalities[0]?.id ?? "",
    ],
  });

  const handleScopeChange = (next: CompareScope) => {
    setScope(next);
    if (next === "provincial" && chartMetric === "propertyTaxPerCapitaCad") {
      setChartMetric("perCapitaSpendingCad");
    } else if (
      next === "municipal" &&
      chartMetric === "debtInterestShareOfRevenuePct"
    ) {
      setChartMetric("perCapitaSpendingCad");
    }
    if (
      next === "provincial" &&
      (sortCol === "propertyTaxPerCapitaCad" || sortCol === "totalEmployees")
    ) {
      setSortCol("perCapitaSpendingCad");
    } else if (
      next === "municipal" &&
      (sortCol === "debtInterestShareOfRevenuePct" ||
        sortCol === "netDebtPerCapitaCad")
    ) {
      setSortCol("perCapitaSpendingCad");
    }
  };

  const handleSort = (col: SortColumn) => {
    if (sortCol === col) {
      setSortDir((prev) => (prev === "desc" ? "asc" : "desc"));
    } else {
      setSortCol(col);
      setSortDir(col === "name" ? "asc" : "desc");
    }
  };

  const sortedRows = useMemo(() => {
    return [...activeList].sort((a, b) => {
      if (sortCol === "name") {
        return sortDir === "asc"
          ? a.name.localeCompare(b.name)
          : b.name.localeCompare(a.name);
      }
      const av = a[sortCol];
      const bv = b[sortCol];
      if (av === null && bv === null) return a.name.localeCompare(b.name);
      if (av === null) return 1;
      if (bv === null) return -1;
      return sortDir === "asc" ? av - bv : bv - av;
    });
  }, [activeList, sortCol, sortDir]);

  const metricTabs: Array<{ key: MetricKey; label: string }> =
    scope === "provincial"
      ? [
          { key: "perCapitaSpendingCad", label: "Per-Capita Spending" },
          { key: "spendingBillions", label: "Total Spending" },
          { key: "surplusDeficitBillions", label: "Surplus / Deficit" },
          {
            key: "debtInterestShareOfRevenuePct",
            label: "Debt Interest (% Rev)",
          },
        ]
      : [
          { key: "perCapitaSpendingCad", label: "Per-Capita Spending" },
          { key: "spendingBillions", label: "Total Spending" },
          { key: "surplusDeficitBillions", label: "Surplus / Deficit" },
          { key: "propertyTaxPerCapitaCad", label: "Property Tax / Capita" },
        ];

  const barData = useMemo(() => {
    const items = activeList.map((j) => {
      const value = j[chartMetric];
      return {
        jurisdiction: j,
        value:
          typeof value === "number" && Number.isFinite(value) ? value : null,
      };
    });

    items.sort((a, b) => {
      if (a.value === null && b.value === null) {
        return a.jurisdiction.name.localeCompare(b.jurisdiction.name);
      }
      if (a.value === null) return 1;
      if (b.value === null) return -1;
      return b.value - a.value;
    });

    const numericValues = items
      .map((i) => i.value)
      .filter((v): v is number => v !== null);
    const maxAbs = Math.max(...numericValues.map((v) => Math.abs(v)), 1);
    const peerMedian = median(numericValues);

    return { items, maxAbs, peerMedian };
  }, [activeList, chartMetric]);

  const formatMetricValue = (key: MetricKey, value: number | null): string => {
    if (value === null) return "N/A";
    if (key === "perCapitaSpendingCad" || key === "propertyTaxPerCapitaCad") {
      return `${formatCad(value)}/cap`;
    }
    if (key === "spendingBillions") return formatBillions(value);
    if (key === "surplusDeficitBillions") return formatBalance(value);
    return `${value.toFixed(1)}%`;
  };

  const [selectedAId, selectedBId] = pairByScope[scope];
  const jurisdictionA =
    activeList.find((j) => j.id === selectedAId) ?? activeList[0] ?? null;
  const jurisdictionB =
    activeList.find((j) => j.id === selectedBId) ??
    activeList[1] ??
    activeList[0] ??
    null;

  const handleDownloadCsv = () => {
    const headers =
      scope === "provincial"
        ? [
            "Jurisdiction",
            "Fiscal Year",
            "Spending ($B)",
            "Revenue ($B)",
            "Surplus/Deficit ($B)",
            "Population",
            "Per-Capita Spending ($)",
            "Debt Interest ($B)",
            "Debt Interest (% Revenue)",
            "Net Debt / Capita ($)",
            "Primary Source",
          ]
        : [
            "Municipality",
            "Province",
            "Fiscal Year",
            "Spending ($B)",
            "Revenue ($B)",
            "Balance ($B)",
            "Population",
            "Per-Capita Spending ($)",
            "Property Tax / Capita ($)",
            "Employees",
            "Primary Source",
          ];

    const rows = sortedRows.map((j) =>
      scope === "provincial"
        ? [
            j.name,
            j.financialYear,
            j.spendingBillions.toFixed(3),
            j.revenueBillions.toFixed(3),
            j.surplusDeficitBillions.toFixed(3),
            j.population ?? "",
            j.perCapitaSpendingCad ?? "",
            j.debtInterestBillions ?? "",
            j.debtInterestShareOfRevenuePct ?? "",
            j.netDebtPerCapitaCad ?? "",
            j.sourceUrl,
          ]
        : [
            j.name,
            j.province,
            j.financialYear,
            j.spendingBillions.toFixed(3),
            j.revenueBillions.toFixed(3),
            j.surplusDeficitBillions.toFixed(3),
            j.population ?? "",
            j.perCapitaSpendingCad ?? "",
            j.propertyTaxPerCapitaCad ?? "",
            j.totalEmployees ?? "",
            j.sourceUrl,
          ],
    );

    const csv = [
      headers.map(escapeCsvCell).join(","),
      ...rows.map((r) => r.map(escapeCsvCell).join(",")),
    ].join("\n");

    const blob = new Blob([`${csv}\n`], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `canada-spends-${scope}-comparison.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleCopyApiUrl = async () => {
    const apiUrl = `${window.location.origin}/api/v1/jurisdictions?level=${scope}&latest=true`;
    try {
      await navigator.clipboard.writeText(apiUrl);
      setCopiedApi(true);
      setTimeout(() => setCopiedApi(false), 2000);
    } catch {
      // Fallback ignored if clipboard blocked
    }
  };

  const SortIcon = ({ col }: { col: SortColumn }) => {
    if (sortCol !== col) {
      return <ArrowUpDown className="h-3.5 w-3.5 opacity-45" />;
    }
    return sortDir === "desc" ? (
      <ArrowDown className="h-3.5 w-3.5 text-primary" />
    ) : (
      <ArrowUp className="h-3.5 w-3.5 text-primary" />
    );
  };

  return (
    <div className="space-y-8">
      {/* Scope toggle & export actions */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
        <div
          className="inline-flex rounded-lg border border-border bg-popover p-1"
          role="tablist"
          aria-label="Jurisdiction level"
        >
          <button
            type="button"
            role="tab"
            aria-selected={scope === "provincial"}
            onClick={() => handleScopeChange("provincial")}
            className={cn(
              "rounded-md px-4 py-1.5 text-sm font-medium transition-colors cursor-pointer",
              scope === "provincial"
                ? "bg-primary text-primary-foreground"
                : "text-charcoal-800 hover:bg-linen-200/60",
            )}
          >
            Provinces ({provinces.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={scope === "municipal"}
            onClick={() => handleScopeChange("municipal")}
            className={cn(
              "rounded-md px-4 py-1.5 text-sm font-medium transition-colors cursor-pointer",
              scope === "municipal"
                ? "bg-primary text-primary-foreground"
                : "text-charcoal-800 hover:bg-linen-200/60",
            )}
          >
            Municipalities ({municipalities.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={handleDownloadCsv}
            className="bg-popover border-border hover:bg-linen-200/50"
          >
            <Download className="h-4 w-4" />
            Download CSV
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={handleCopyApiUrl}
            className="bg-popover border-border hover:bg-linen-200/50"
          >
            {copiedApi ? (
              <>
                <Check className="h-4 w-4 text-pine-700" />
                Copied API URL
              </>
            ) : (
              <>
                <Copy className="h-4 w-4" />
                Copy JSON API URL
              </>
            )}
          </Button>
        </div>
      </div>

      {/* Horizontal comparison bars */}
      <div className="rounded-xl border border-border bg-popover p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div className="flex flex-wrap gap-1.5">
            {metricTabs.map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setChartMetric(tab.key)}
                className={cn(
                  "rounded-md px-3 py-1.5 text-xs sm:text-sm font-medium transition-colors border cursor-pointer",
                  chartMetric === tab.key
                    ? "bg-charcoal-1000 text-linen-50 border-charcoal-1000"
                    : "bg-background text-charcoal-800 border-border hover:bg-linen-200/60",
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs font-mono text-charcoal-700">
            {barData.peerMedian !== null && (
              <span>
                Peer median:{" "}
                <strong className="text-foreground">
                  {formatMetricValue(chartMetric, barData.peerMedian)}
                </strong>
              </span>
            )}
            {scope === "provincial" &&
              federal &&
              chartMetric !== "propertyTaxPerCapitaCad" && (
                <span>
                  Federal ({federal.financialYear}):{" "}
                  <strong className="text-foreground">
                    {formatMetricValue(chartMetric, federal[chartMetric])}
                  </strong>
                </span>
              )}
          </div>
        </div>

        <div className="space-y-3">
          {barData.items.map(({ jurisdiction: j, value }) => {
            const isDiverging = chartMetric === "surplusDeficitBillions";
            const pctWidth =
              value !== null
                ? Math.max(2, (Math.abs(value) / barData.maxAbs) * 100)
                : 0;
            const medianPosPct =
              !isDiverging &&
              barData.peerMedian !== null &&
              barData.peerMedian > 0
                ? Math.min(100, (barData.peerMedian / barData.maxAbs) * 100)
                : null;

            const barColor = isDiverging
              ? value !== null && value < 0
                ? "bg-primary"
                : "bg-pine-600"
              : "bg-primary/85";

            return (
              <div
                key={j.id}
                className="grid grid-cols-1 sm:grid-cols-[180px_1fr_110px] items-center gap-2 sm:gap-4"
              >
                <div className="flex items-baseline justify-between sm:justify-start gap-2">
                  <Link
                    href={localizedPath(j.webPath, lang)}
                    className="font-display font-medium text-foreground hover:text-primary hover:underline truncate"
                  >
                    {j.name}
                  </Link>
                  <span className="text-xs font-mono text-charcoal-600 shrink-0">
                    {j.financialYear}
                  </span>
                </div>

                <div className="relative h-6 rounded bg-linen-200/70 overflow-hidden">
                  {value !== null ? (
                    <div
                      className={cn(
                        "h-full rounded transition-all duration-300",
                        barColor,
                      )}
                      style={{ width: `${pctWidth}%` }}
                    />
                  ) : (
                    <div className="h-full flex items-center px-2 text-xs text-charcoal-500">
                      Not reported
                    </div>
                  )}
                  {medianPosPct !== null && (
                    <div
                      className="pointer-events-none absolute top-0 bottom-0 border-l-2 border-dashed border-charcoal-900/70"
                      style={{ left: `${medianPosPct}%` }}
                      title={`Peer median: ${formatMetricValue(chartMetric, barData.peerMedian)}`}
                    />
                  )}
                </div>

                <div
                  className={cn(
                    "font-mono text-sm tabular-nums sm:text-right font-medium",
                    isDiverging && value !== null && value < 0
                      ? "text-primary"
                      : isDiverging && value !== null && value > 0
                        ? "text-pine-700"
                        : "text-foreground",
                  )}
                >
                  {formatMetricValue(chartMetric, value)}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Sortable comparison table */}
      <div className="rounded-xl border border-border bg-popover overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="border-b border-border bg-linen-200/50 text-left text-xs uppercase tracking-wide text-charcoal-700">
                <th className="py-3 pl-4 pr-3 font-medium">
                  <button
                    type="button"
                    onClick={() => handleSort("name")}
                    className="inline-flex items-center gap-1.5 hover:text-foreground cursor-pointer"
                  >
                    {scope === "provincial" ? "Province" : "Municipality"}
                    <SortIcon col="name" />
                  </button>
                </th>
                <th className="py-3 px-3 font-medium">FY</th>
                <th className="py-3 px-3 font-medium text-right">
                  <button
                    type="button"
                    onClick={() => handleSort("spendingBillions")}
                    className="inline-flex items-center justify-end gap-1.5 hover:text-foreground cursor-pointer ml-auto"
                  >
                    Spending
                    <SortIcon col="spendingBillions" />
                  </button>
                </th>
                <th className="py-3 px-3 font-medium text-right">
                  <button
                    type="button"
                    onClick={() => handleSort("revenueBillions")}
                    className="inline-flex items-center justify-end gap-1.5 hover:text-foreground cursor-pointer ml-auto"
                  >
                    Revenue
                    <SortIcon col="revenueBillions" />
                  </button>
                </th>
                <th className="py-3 px-3 font-medium text-right">
                  <button
                    type="button"
                    onClick={() => handleSort("surplusDeficitBillions")}
                    className="inline-flex items-center justify-end gap-1.5 hover:text-foreground cursor-pointer ml-auto"
                  >
                    Balance
                    <SortIcon col="surplusDeficitBillions" />
                  </button>
                </th>
                <th className="py-3 px-3 font-medium text-right">
                  <button
                    type="button"
                    onClick={() => handleSort("perCapitaSpendingCad")}
                    className="inline-flex items-center justify-end gap-1.5 hover:text-foreground cursor-pointer ml-auto"
                  >
                    Per Capita
                    <SortIcon col="perCapitaSpendingCad" />
                  </button>
                </th>
                {scope === "provincial" ? (
                  <>
                    <th className="py-3 px-3 font-medium text-right">
                      <button
                        type="button"
                        onClick={() =>
                          handleSort("debtInterestShareOfRevenuePct")
                        }
                        className="inline-flex items-center justify-end gap-1.5 hover:text-foreground cursor-pointer ml-auto"
                      >
                        Debt Int. (% Rev)
                        <SortIcon col="debtInterestShareOfRevenuePct" />
                      </button>
                    </th>
                    <th className="py-3 pl-3 pr-4 font-medium text-right">
                      <button
                        type="button"
                        onClick={() => handleSort("netDebtPerCapitaCad")}
                        className="inline-flex items-center justify-end gap-1.5 hover:text-foreground cursor-pointer ml-auto"
                      >
                        Net Debt / Cap
                        <SortIcon col="netDebtPerCapitaCad" />
                      </button>
                    </th>
                  </>
                ) : (
                  <>
                    <th className="py-3 px-3 font-medium text-right">
                      <button
                        type="button"
                        onClick={() => handleSort("propertyTaxPerCapitaCad")}
                        className="inline-flex items-center justify-end gap-1.5 hover:text-foreground cursor-pointer ml-auto"
                      >
                        Prop. Tax / Cap
                        <SortIcon col="propertyTaxPerCapitaCad" />
                      </button>
                    </th>
                    <th className="py-3 pl-3 pr-4 font-medium text-right">
                      <button
                        type="button"
                        onClick={() => handleSort("totalEmployees")}
                        className="inline-flex items-center justify-end gap-1.5 hover:text-foreground cursor-pointer ml-auto"
                      >
                        Staff
                        <SortIcon col="totalEmployees" />
                      </button>
                    </th>
                  </>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {sortedRows.map((j) => (
                <tr
                  key={j.id}
                  className="hover:bg-linen-100/70 transition-colors"
                >
                  <td className="py-3 pl-4 pr-3 font-display font-medium">
                    <Link
                      href={localizedPath(j.webPath, lang)}
                      className="text-foreground hover:text-primary hover:underline inline-flex items-center gap-1"
                    >
                      {j.name}
                    </Link>
                  </td>
                  <td className="py-3 px-3 font-mono text-xs text-charcoal-600">
                    {j.financialYear}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums font-medium">
                    {formatBillions(j.spendingBillions)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-charcoal-800">
                    {formatBillions(j.revenueBillions)}
                  </td>
                  <td
                    className={cn(
                      "py-3 px-3 text-right font-mono tabular-nums font-medium",
                      j.surplusDeficitBillions < 0
                        ? "text-primary"
                        : "text-pine-700",
                    )}
                  >
                    {formatBalance(j.surplusDeficitBillions)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums font-medium">
                    {formatCad(j.perCapitaSpendingCad)}
                  </td>
                  {scope === "provincial" ? (
                    <>
                      <td className="py-3 px-3 text-right font-mono tabular-nums">
                        {formatPct(j.debtInterestShareOfRevenuePct)}
                      </td>
                      <td className="py-3 pl-3 pr-4 text-right font-mono tabular-nums text-charcoal-800">
                        {formatCad(j.netDebtPerCapitaCad)}
                      </td>
                    </>
                  ) : (
                    <>
                      <td className="py-3 px-3 text-right font-mono tabular-nums">
                        {formatCad(j.propertyTaxPerCapitaCad)}
                      </td>
                      <td className="py-3 pl-3 pr-4 text-right font-mono tabular-nums text-charcoal-800">
                        {j.totalEmployees !== null
                          ? Math.round(j.totalEmployees).toLocaleString("en-CA")
                          : "—"}
                      </td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Side-by-side two-jurisdiction diff card */}
      {jurisdictionA && jurisdictionB && activeList.length >= 2 && (
        <div className="rounded-xl border border-border bg-popover p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
            <h2 className="font-display text-xl font-bold text-foreground">
              Head-to-Head Comparison
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="First jurisdiction"
                value={jurisdictionA.id}
                onChange={(e) =>
                  setPairByScope((prev) => ({
                    ...prev,
                    [scope]: [e.target.value, prev[scope][1]],
                  }))
                }
                className="h-9 rounded-md border border-border bg-background px-3 text-sm font-medium text-foreground"
              >
                {activeList.map((j) => (
                  <option key={j.id} value={j.id}>
                    {j.name} ({j.financialYear})
                  </option>
                ))}
              </select>
              <span className="text-xs font-mono uppercase text-charcoal-600 px-1">
                vs
              </span>
              <select
                aria-label="Second jurisdiction"
                value={jurisdictionB.id}
                onChange={(e) =>
                  setPairByScope((prev) => ({
                    ...prev,
                    [scope]: [prev[scope][0], e.target.value],
                  }))
                }
                className="h-9 rounded-md border border-border bg-background px-3 text-sm font-medium text-foreground"
              >
                {activeList.map((j) => (
                  <option key={j.id} value={j.id}>
                    {j.name} ({j.financialYear})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="border-b border-border text-xs uppercase tracking-wide text-charcoal-600">
                  <th className="py-2 pr-3 text-left font-medium">Metric</th>
                  <th className="py-2 px-3 text-right font-medium">
                    {jurisdictionA.name}
                  </th>
                  <th className="py-2 px-3 text-right font-medium">
                    {jurisdictionB.name}
                  </th>
                  <th className="py-2 pl-3 text-right font-medium">
                    Diff (B vs A)
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60 font-mono tabular-nums">
                <tr>
                  <td className="py-2.5 pr-3 font-sans text-charcoal-900">
                    Total Spending
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    {formatBillions(jurisdictionA.spendingBillions)}
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    {formatBillions(jurisdictionB.spendingBillions)}
                  </td>
                  <td className="py-2.5 pl-3 text-right text-charcoal-700">
                    {formatDeltaPct(
                      jurisdictionA.spendingBillions,
                      jurisdictionB.spendingBillions,
                    )}
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-3 font-sans text-charcoal-900">
                    Total Revenue
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    {formatBillions(jurisdictionA.revenueBillions)}
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    {formatBillions(jurisdictionB.revenueBillions)}
                  </td>
                  <td className="py-2.5 pl-3 text-right text-charcoal-700">
                    {formatDeltaPct(
                      jurisdictionA.revenueBillions,
                      jurisdictionB.revenueBillions,
                    )}
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-3 font-sans text-charcoal-900">
                    Surplus / Deficit
                  </td>
                  <td
                    className={cn(
                      "py-2.5 px-3 text-right",
                      jurisdictionA.surplusDeficitBillions < 0
                        ? "text-primary"
                        : "text-pine-700",
                    )}
                  >
                    {formatBalance(jurisdictionA.surplusDeficitBillions)}
                  </td>
                  <td
                    className={cn(
                      "py-2.5 px-3 text-right",
                      jurisdictionB.surplusDeficitBillions < 0
                        ? "text-primary"
                        : "text-pine-700",
                    )}
                  >
                    {formatBalance(jurisdictionB.surplusDeficitBillions)}
                  </td>
                  <td className="py-2.5 pl-3 text-right text-charcoal-700">
                    {formatBalance(
                      jurisdictionB.surplusDeficitBillions -
                        jurisdictionA.surplusDeficitBillions,
                    )}
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-3 font-sans text-charcoal-900">
                    Per-Capita Spending
                  </td>
                  <td className="py-2.5 px-3 text-right font-semibold">
                    {formatCad(jurisdictionA.perCapitaSpendingCad)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-semibold">
                    {formatCad(jurisdictionB.perCapitaSpendingCad)}
                  </td>
                  <td className="py-2.5 pl-3 text-right text-charcoal-700">
                    {jurisdictionA.perCapitaSpendingCad !== null &&
                    jurisdictionB.perCapitaSpendingCad !== null
                      ? `${formatCad(
                          jurisdictionB.perCapitaSpendingCad -
                            jurisdictionA.perCapitaSpendingCad,
                        )} (${formatDeltaPct(
                          jurisdictionA.perCapitaSpendingCad,
                          jurisdictionB.perCapitaSpendingCad,
                        )})`
                      : "—"}
                  </td>
                </tr>
                {scope === "provincial" ? (
                  <tr>
                    <td className="py-2.5 pr-3 font-sans text-charcoal-900">
                      Debt Interest (% of Revenue)
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      {formatPct(jurisdictionA.debtInterestShareOfRevenuePct)}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      {formatPct(jurisdictionB.debtInterestShareOfRevenuePct)}
                    </td>
                    <td className="py-2.5 pl-3 text-right text-charcoal-700">
                      {jurisdictionA.debtInterestShareOfRevenuePct !== null &&
                      jurisdictionB.debtInterestShareOfRevenuePct !== null
                        ? `${(
                            jurisdictionB.debtInterestShareOfRevenuePct -
                            jurisdictionA.debtInterestShareOfRevenuePct
                          ).toFixed(1)} pp`
                        : "—"}
                    </td>
                  </tr>
                ) : (
                  <tr>
                    <td className="py-2.5 pr-3 font-sans text-charcoal-900">
                      Property Tax per Capita
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      {formatCad(jurisdictionA.propertyTaxPerCapitaCad)}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      {formatCad(jurisdictionB.propertyTaxPerCapitaCad)}
                    </td>
                    <td className="py-2.5 pl-3 text-right text-charcoal-700">
                      {formatDeltaPct(
                        jurisdictionA.propertyTaxPerCapitaCad,
                        jurisdictionB.propertyTaxPerCapitaCad,
                      )}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="mt-5 grid grid-cols-1 md:grid-cols-2 gap-4 pt-4 border-t border-border/60">
            {[jurisdictionA, jurisdictionB].map((j, idx) => (
              <div
                key={`${j.id}-${idx}`}
                className="rounded-lg bg-background/70 border border-border/60 p-4"
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="font-display font-semibold text-foreground">
                    {j.name} — Top Spending Areas
                  </span>
                  <Link
                    href={localizedPath(j.webPath, lang)}
                    className="text-xs font-medium text-primary hover:underline inline-flex items-center gap-1"
                  >
                    Sankey <ArrowRight className="h-3 w-3" />
                  </Link>
                </div>
                <ul className="space-y-1.5 text-sm">
                  {j.departments
                    .filter((d) => d.amountBillions > 0)
                    .slice(0, 3)
                    .map((dept) => (
                      <li
                        key={dept.slug}
                        className="flex items-baseline justify-between gap-2"
                      >
                        <span className="truncate text-charcoal-800">
                          {dept.name}
                        </span>
                        <span className="font-mono text-xs tabular-nums text-charcoal-700 shrink-0">
                          {formatBillions(dept.amountBillions)} (
                          {dept.shareOfTotalPct.toFixed(1)}%)
                        </span>
                      </li>
                    ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      )}

      <p className="text-xs text-charcoal-600 leading-relaxed">
        Figures reflect each jurisdiction&apos;s latest Public Accounts or
        audited Consolidated Financial Statements (CAD billions). Population
        denominators use report values where published or Statistics Canada 2024
        estimates. Municipal comparisons reflect provincial mandate differences
        (such as city-funded transit and social housing in Toronto).
      </p>
    </div>
  );
}
