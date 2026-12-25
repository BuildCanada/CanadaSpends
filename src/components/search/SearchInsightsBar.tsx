"use client";

import { useCallback, useMemo } from "react";
import { useInstantSearch } from "react-instantsearch";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  computeSearchInsights,
  formatCompactCurrency,
  formatSignedCurrency,
  toggleRefinementInUiState,
  type FacetPill,
  type InsightFacetAttribute,
  type SearchResultsLike,
} from "./insights";

interface FacetPillGroupProps {
  label: string;
  pills: ReadonlyArray<FacetPill>;
  onToggle: (attribute: InsightFacetAttribute, value: string) => void;
}

function FacetPillGroup({ label, pills, onToggle }: FacetPillGroupProps) {
  if (pills.length === 0) {
    return null;
  }

  return (
    <div className="flex flex-col gap-1.5 sm:flex-row sm:items-start sm:gap-3">
      <span className="pt-0.5 text-xs font-medium text-charcoal-700 sm:w-28 sm:shrink-0">
        {label}
      </span>
      <div className="flex flex-wrap gap-1.5">
        {pills.map((pill) => (
          <button
            key={`${pill.attribute}-${pill.value}`}
            type="button"
            aria-pressed={pill.isRefined}
            title={`${pill.value} (${pill.count.toLocaleString("en-CA")})`}
            onClick={() => onToggle(pill.attribute, pill.value)}
            className={cn(
              "inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-auburn-800/40",
              pill.isRefined
                ? "border-auburn-800 bg-auburn-800 text-linen-50 hover:bg-auburn-900"
                : "border-charcoal-200 bg-linen-100 text-charcoal-900 hover:border-auburn-400 hover:bg-auburn-50 hover:text-auburn-900",
            )}
          >
            <span className="max-w-[220px] truncate font-medium">
              {pill.value}
            </span>
            <span
              className={cn(
                "shrink-0 tabular-nums text-[11px]",
                pill.isRefined ? "text-linen-100/90" : "text-charcoal-600",
              )}
            >
              {pill.count.toLocaleString("en-CA")}
            </span>
            {pill.isRefined && (
              <X className="h-3 w-3 shrink-0 opacity-90" aria-hidden="true" />
            )}
          </button>
        ))}
      </div>
    </div>
  );
}

export function SearchInsightsBar() {
  const { results, indexUiState, setIndexUiState, status } = useInstantSearch();

  const summary = useMemo(
    () =>
      computeSearchInsights(
        results as SearchResultsLike | undefined,
        indexUiState.refinementList,
      ),
    [results, indexUiState.refinementList],
  );

  const handleTogglePill = useCallback(
    (attribute: InsightFacetAttribute, value: string) => {
      setIndexUiState((prevUiState) =>
        toggleRefinementInUiState(prevUiState, attribute, value),
      );
    },
    [setIndexUiState],
  );

  const hasAnyPills =
    summary.topDepartments.length > 0 ||
    summary.topRecipients.length > 0 ||
    summary.fiscalYears.length > 0;

  if (summary.matchingRecords === 0 && !hasAnyPills) {
    return null;
  }

  const isUpdating = status === "loading" || status === "stalled";

  return (
    <section
      aria-label="Search summary"
      className={cn(
        "mb-4 rounded-lg border border-charcoal-200 bg-linen-50 p-4 transition-opacity",
        isUpdating && "opacity-70",
      )}
    >
      <div className="flex flex-wrap items-baseline gap-x-8 gap-y-2 border-b border-linen-200 pb-3">
        <div>
          <div className="text-[11px] font-medium uppercase tracking-wide text-charcoal-600">
            Matching records
          </div>
          <div className="text-xl font-semibold text-charcoal-1000 tabular-nums">
            {summary.matchingRecords.toLocaleString("en-CA")}
          </div>
        </div>

        {summary.visibleCount > 0 && (
          <div>
            <div className="text-[11px] font-medium uppercase tracking-wide text-charcoal-600">
              {summary.isPartialPage ? "Visible page spend" : "Total spend"}
            </div>
            <div className="flex flex-wrap items-baseline gap-2">
              <span
                className="text-xl font-semibold text-auburn-800 tabular-nums"
                title={formatSignedCurrency(summary.visibleSpendTotal)}
              >
                {formatCompactCurrency(summary.visibleSpendTotal)}
              </span>
              {summary.isPartialPage && (
                <span className="text-xs text-charcoal-600 tabular-nums">
                  {summary.visibleCount.toLocaleString("en-CA")} of{" "}
                  {summary.matchingRecords.toLocaleString("en-CA")} shown
                </span>
              )}
            </div>
          </div>
        )}
      </div>

      {hasAnyPills && (
        <div className="mt-3 flex flex-col gap-2.5">
          <FacetPillGroup
            label="Top Departments"
            pills={summary.topDepartments}
            onToggle={handleTogglePill}
          />
          <FacetPillGroup
            label="Top Recipients"
            pills={summary.topRecipients}
            onToggle={handleTogglePill}
          />
          <FacetPillGroup
            label="Fiscal Years"
            pills={summary.fiscalYears}
            onToggle={handleTogglePill}
          />
        </div>
      )}
    </section>
  );
}
