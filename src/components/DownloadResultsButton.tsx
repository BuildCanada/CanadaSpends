"use client";

import { useState, useMemo, useCallback } from "react";
import { useInstantSearch } from "react-instantsearch";
import { Button } from "@/components/button";
import { Download } from "lucide-react";
import { SearchResult } from "../types/search";
import { convertResultsToCsv } from "../utils/csvUtils";
import { toast } from "sonner";
import { searchClient } from "./Search";
import { resolveDownloadIndexName } from "./search/sortState";
import { classifySearchError } from "./search/searchError";

const MAX_DOWNLOAD_ROWS = 1000;
const BATCH_SIZE = 250;

interface SearchBatchRequest {
  indexName: string;
  params: {
    query: string;
    hitsPerPage: number;
    page: number;
    facetFilters: Array<string | string[]>;
    facets: string[];
  };
}

interface SearchBatchResponse {
  results?: Array<{
    hits?: SearchResult[];
  }>;
}

interface BatchSearchClient {
  search: (requests: SearchBatchRequest[]) => Promise<SearchBatchResponse>;
}

// --- DownloadResultsButton Component ---
export function DownloadResultsButton() {
  const { results, indexUiState } = useInstantSearch();
  const [isDownloading, setIsDownloading] = useState(false);
  const totalHits = results?.nbHits ?? 0;
  const [downloadedCount, setDownloadedCount] = useState(0);
  const hitsToFetchTotal = useMemo(
    () => Math.min(totalHits, MAX_DOWNLOAD_ROWS),
    [totalHits],
  );

  const handleDownload = useCallback(async () => {
    if (totalHits > MAX_DOWNLOAD_ROWS) {
      toast.warning(
        `Downloads are limited to ${MAX_DOWNLOAD_ROWS.toLocaleString("en-CA")} results.`,
        {
          description: "Apply filters to narrow the result set.",
        },
      );
      return;
    }
    if (hitsToFetchTotal === 0) return;

    setIsDownloading(true);
    setDownloadedCount(0);
    let allDownloadedHits: SearchResult[] = [];
    let currentPage = 0;

    try {
      const currentQuery = indexUiState.query ?? "";
      const downloadIndexName = resolveDownloadIndexName(indexUiState.sortBy);

      const facetFilters: Array<string | string[]> = [];
      const refinementList = indexUiState.refinementList || {};
      Object.entries(refinementList).forEach(([attribute, values]) => {
        if (values && values.length > 0) {
          const filtersForAttribute = values.map((v) => `${attribute}:${v}`);
          if (filtersForAttribute.length === 1) {
            facetFilters.push(filtersForAttribute[0]);
          } else if (filtersForAttribute.length > 1) {
            facetFilters.push(filtersForAttribute);
          }
        }
      });

      const batchSearchClient = searchClient as unknown as BatchSearchClient;

      while (allDownloadedHits.length < hitsToFetchTotal) {
        const pageToFetch = currentPage;
        setDownloadedCount(allDownloadedHits.length);

        const searchParams = {
          query: currentQuery,
          hitsPerPage: BATCH_SIZE,
          page: pageToFetch,
          facetFilters,
          facets: [] as string[],
        };

        const searchResponse = await batchSearchClient.search([
          { indexName: downloadIndexName, params: searchParams },
        ]);
        const hitsFromPage = searchResponse.results?.[0]?.hits ?? [];

        if (hitsFromPage.length === 0) {
          break;
        }

        allDownloadedHits = allDownloadedHits.concat(hitsFromPage);
        currentPage++;

        if (currentPage > MAX_DOWNLOAD_ROWS / BATCH_SIZE + 2) {
          break;
        }
      }

      setDownloadedCount(allDownloadedHits.length);

      if (allDownloadedHits.length === 0) {
        return;
      }

      const csvData = convertResultsToCsv(allDownloadedHits);
      if (!csvData) {
        return;
      }

      const blob = new Blob([csvData], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.setAttribute("href", url);
      const date = new Date().toISOString().split("T")[0];
      link.setAttribute("download", `search-results-${date}.csv`);
      link.style.visibility = "hidden";
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (error) {
      const classified = classifySearchError(error);
      toast.error("Download failed", {
        description: classified.message,
      });
    } finally {
      setIsDownloading(false);
    }
  }, [indexUiState, totalHits, hitsToFetchTotal]);

  return (
    <Button
      variant="outline"
      size="sm"
      onClick={handleDownload}
      disabled={isDownloading || totalHits === 0}
      className="h-9"
    >
      <Download className="mr-2 h-4 w-4" />
      {isDownloading
        ? `Downloading ${downloadedCount}/${hitsToFetchTotal}...`
        : "Download Results"}
    </Button>
  );
}
