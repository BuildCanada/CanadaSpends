"use client";

import { useSyncExternalStore } from "react";
import type { ReactNode } from "react";

export const MOBILE_MEDIA_QUERY = "(max-width: 767px)";

export function subscribeToMobileMediaQuery(callback: () => void): () => void {
  if (
    typeof window === "undefined" ||
    typeof window.matchMedia !== "function"
  ) {
    return () => {};
  }

  const mediaQuery = window.matchMedia(MOBILE_MEDIA_QUERY);
  mediaQuery.addEventListener("change", callback);
  return () => mediaQuery.removeEventListener("change", callback);
}

export function getMobileSnapshot(): boolean {
  if (
    typeof window === "undefined" ||
    typeof window.matchMedia !== "function"
  ) {
    return false;
  }

  return window.matchMedia(MOBILE_MEDIA_QUERY).matches;
}

function getMobileServerSnapshot(): boolean {
  return false;
}

/**
 * Hydration-safe viewport check matching Tailwind's `md` (768px) breakpoint.
 * Returns `false` on SSR and initial hydration so server and client markup match
 * without emitting duplicate mobile + desktop DOM trees.
 */
export function useIsMobile(): boolean {
  return useSyncExternalStore(
    subscribeToMobileMediaQuery,
    getMobileSnapshot,
    getMobileServerSnapshot,
  );
}

export interface PaginatedResult<T> {
  items: T[];
  currentPage: number;
  totalPages: number;
  startIndex: number;
  endIndex: number;
}

export function paginateItems<T>(
  items: T[],
  page: number,
  pageSize: number,
  options?: { showAll?: boolean; extraItems?: number },
): PaginatedResult<T> {
  const safePageSize = Math.max(1, pageSize);
  const totalPages = Math.max(1, Math.ceil(items.length / safePageSize));
  const currentPage = Math.min(Math.max(1, Math.floor(page)), totalPages);

  if (options?.showAll) {
    return {
      items,
      currentPage: 1,
      totalPages,
      startIndex: 0,
      endIndex: items.length,
    };
  }

  const startIndex = (currentPage - 1) * safePageSize;
  const extra = Math.max(0, options?.extraItems ?? 0);
  const endIndex = Math.min(startIndex + safePageSize + extra, items.length);

  return {
    items: items.slice(startIndex, endIndex),
    currentPage,
    totalPages,
    startIndex,
    endIndex,
  };
}

export function getVisiblePageNumbers(
  currentPage: number,
  totalPages: number,
): Array<number | "ellipsis"> {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }

  const pages: Array<number | "ellipsis"> = [1];
  let windowStart = Math.max(2, currentPage - 1);
  let windowEnd = Math.min(totalPages - 1, currentPage + 1);

  if (currentPage <= 2) {
    windowEnd = Math.min(totalPages - 1, 3);
  } else if (currentPage >= totalPages - 1) {
    windowStart = Math.max(2, totalPages - 2);
  }

  if (windowStart > 2) {
    pages.push("ellipsis");
  }

  for (let p = windowStart; p <= windowEnd; p++) {
    pages.push(p);
  }

  if (windowEnd < totalPages - 1) {
    pages.push("ellipsis");
  }

  pages.push(totalPages);
  return pages;
}

interface PaginationControlsProps {
  currentPage: number;
  totalPages: number;
  totalItems: number;
  startIndex: number;
  endIndex: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  showAll?: boolean;
  onToggleShowAll?: () => void;
  extraAction?: ReactNode;
}

export function PaginationControls({
  currentPage,
  totalPages,
  totalItems,
  startIndex,
  endIndex,
  pageSize,
  onPageChange,
  showAll = false,
  onToggleShowAll,
  extraAction,
}: PaginationControlsProps) {
  if (totalItems <= pageSize && !showAll) {
    return null;
  }

  const visiblePages = getVisiblePageNumbers(currentPage, totalPages);

  return (
    <nav
      aria-label="Pagination"
      className="mt-6 flex flex-col sm:flex-row items-center justify-between gap-4 border-t border-gray-200 pt-4"
    >
      <p className="text-sm text-gray-600">
        {startIndex + 1}–{endIndex} of {totalItems}
      </p>

      {!showAll && totalPages > 1 && (
        <div className="flex flex-wrap items-center justify-center gap-1">
          <button
            type="button"
            onClick={() => onPageChange(currentPage - 1)}
            disabled={currentPage <= 1}
            aria-label="Previous page"
            className="px-3 py-1.5 text-sm font-medium border border-gray-300 bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            Previous
          </button>

          {visiblePages.map((entry, idx) =>
            entry === "ellipsis" ? (
              <span
                key={`ellipsis-${idx}`}
                className="px-2 py-1.5 text-sm text-gray-400 select-none"
                aria-hidden="true"
              >
                …
              </span>
            ) : (
              <button
                key={entry}
                type="button"
                onClick={() => onPageChange(entry)}
                aria-current={entry === currentPage ? "page" : undefined}
                aria-label={`Page ${entry}`}
                className={`min-w-[2.25rem] px-2.5 py-1.5 text-sm font-medium border transition-colors ${
                  entry === currentPage
                    ? "bg-auburn-700 text-white border-auburn-700"
                    : "bg-white text-gray-700 border-gray-300 hover:bg-gray-50"
                }`}
              >
                {entry}
              </button>
            ),
          )}

          <button
            type="button"
            onClick={() => onPageChange(currentPage + 1)}
            disabled={currentPage >= totalPages}
            aria-label="Next page"
            className="px-3 py-1.5 text-sm font-medium border border-gray-300 bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            Next
          </button>
        </div>
      )}

      <div className="flex items-center gap-2">
        {extraAction}
        {onToggleShowAll && (
          <button
            type="button"
            onClick={onToggleShowAll}
            className="px-3 py-1.5 text-sm font-medium border border-gray-300 bg-gray-50 hover:bg-gray-100 text-gray-700 transition-colors"
          >
            {showAll ? `Show ${pageSize} per page` : `Show all (${totalItems})`}
          </button>
        )}
      </div>
    </nav>
  );
}
