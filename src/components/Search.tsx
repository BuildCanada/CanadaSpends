"use client";
import {
  InstantSearch,
  SearchBox,
  Hits,
  Pagination,
  HitsPerPage,
  useInstantSearch,
  useInstantSearchContext,
  useSortBy,
} from "react-instantsearch";
import "./search.css";
import TypesenseInstantSearchAdapter from "typesense-instantsearch-adapter";
import { useMemo, useState, useCallback } from "react";
import { Share, X, Linkedin, Facebook, Copy } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/button";
import { H3 } from "@/components/Layout";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/dropdown-menu";
import { RefinementListCombobox } from "./RefinementListCombobox";
import { DownloadResultsButton } from "./DownloadResultsButton";
import { HitCard } from "./HitCard";
import { ResultsTable } from "./ResultsTable";
import { IndividualRefinementChips } from "./IndividualRefinementChips";
import { SearchErrorBanner } from "./search/SearchErrorBanner";
import { SearchInsightsBar } from "./search/SearchInsightsBar";
import { hasActiveSearch } from "./search/insights";
import {
  TYPESENSE_RETRY_CONFIG,
  deriveSearchErrorBannerState,
  triggerSearchRetry,
} from "./search/searchError";
import {
  MAIN_INDEX_NAME,
  SORT_BY_WIDGET_ITEMS,
  SORT_OPTIONS,
  applySortToIndexUiState,
  createSearchStateMapping,
  indexNameToSortOption,
} from "./search/sortState";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/select";

// Define adapter, client, and index name outside components and export needed constants
const typesenseAdapter = new TypesenseInstantSearchAdapter({
  server: {
    apiKey: "YpZamILESYThUVYZZ87dIBuJorHtRPfa",
    nodes: [
      { host: "search.canadasbuilding.com", port: 443, protocol: "https" },
    ],
    ...TYPESENSE_RETRY_CONFIG,
  },
  additionalSearchParameters: {
    query_by: "recipient,program,description",
    query_by_weights: "4,2,1",
  },
});
export const searchClient = typesenseAdapter.searchClient;
export const mainIndexName = MAIN_INDEX_NAME;

// --- SearchControls Component ---
function SearchControls() {
  const {
    results,
    uiState,
    indexUiState,
    setIndexUiState,
    status,
    error,
    refresh,
  } = useInstantSearch({ catchError: true });
  const searchInstance = useInstantSearchContext();
  const { currentRefinement: currentSortRefinement } = useSortBy({
    items: SORT_BY_WIDGET_ITEMS,
  });

  const isSearchActive = useMemo(
    () => hasActiveSearch(indexUiState),
    [indexUiState],
  );

  const errorState = useMemo(
    () => deriveSearchErrorBannerState(status, error),
    [status, error],
  );

  const handleRetry = useCallback(() => {
    triggerSearchRetry(errorState.isRetrying, refresh);
  }, [errorState.isRetrying, refresh]);

  const totalHits = results?.nbHits ?? 0;
  const isLoading = status === "loading" || status === "stalled";

  const [viewMode, setViewMode] = useState<"table" | "cards">("table");
  const [copyStatus, setCopyStatus] = useState("Copy Link");

  const getCurrentUrl = useCallback(() => {
    try {
      const liveUrl = searchInstance.createURL(uiState);
      if (liveUrl && liveUrl !== "#") {
        return liveUrl;
      }
    } catch {
      // Fall back to window.location.href if InstantSearch has not started yet.
    }
    return window.location.href;
  }, [searchInstance, uiState]);

  const shareOnPlatform = useCallback(
    (platform: "x" | "facebook" | "linkedin") => {
      const url = getCurrentUrl();
      let shareUrl = "";
      const text = encodeURIComponent(
        "Check out these Canadian government spending results:",
      );

      switch (platform) {
        case "x":
          shareUrl = `https://twitter.com/intent/tweet?url=${encodeURIComponent(url)}&text=${text}`;
          break;
        case "facebook":
          shareUrl = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`;
          break;
        case "linkedin":
          shareUrl = `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`;
          break;
      }
      if (shareUrl) {
        window.open(shareUrl, "_blank", "noopener,noreferrer");
      }
    },
    [getCurrentUrl],
  );

  const handleCopyLink = useCallback(() => {
    const url = getCurrentUrl();
    if (navigator.clipboard) {
      navigator.clipboard
        .writeText(url)
        .then(() => {
          setCopyStatus("Copied!");
          setTimeout(() => setCopyStatus("Copy Link"), 2000);
        })
        .catch(() => {
          setCopyStatus("Error");
          setTimeout(() => setCopyStatus("Copy Link"), 2000);
        });
    } else {
      try {
        const textArea = document.createElement("textarea");
        textArea.value = url;
        document.body.appendChild(textArea);
        textArea.focus();
        textArea.select();
        document.execCommand("copy");
        document.body.removeChild(textArea);
        setCopyStatus("Copied!");
        setTimeout(() => setCopyStatus("Copy Link"), 2000);
      } catch {
        setCopyStatus("Error copying");
        setTimeout(() => setCopyStatus("Copy Link"), 2000);
      }
    }
  }, [getCurrentUrl]);

  const handleSortChange = useCallback(
    (value: string) => {
      setIndexUiState((prevUiState) =>
        applySortToIndexUiState(prevUiState, value),
      );
    },
    [setIndexUiState],
  );

  const currentSortValueForSelect = useMemo(
    () => indexNameToSortOption(currentSortRefinement || indexUiState.sortBy),
    [currentSortRefinement, indexUiState.sortBy],
  );

  return (
    <>
      <div className="px-4">
        <SearchBox
          placeholder="Search federal spending…"
          classNames={{
            root: "mb-4 relative",
            form: "",
            input: "",
            submit: "",
            reset: "",
          }}
        />
      </div>
      <div className="w-full px-4 mt-2 pb-2 border-b border-charcoal-300">
        <div className="flex flex-wrap gap-2">
          <RefinementListCombobox
            attribute="payer"
            placeholder="Department"
            width="w-[145px]"
            sortBy={["name:asc"]}
          />
          <RefinementListCombobox
            attribute="fiscal_year"
            placeholder="Fiscal Year"
            width="w-[130px]"
            sortBy={["name:desc"]}
          />
          <RefinementListCombobox
            attribute="recipient"
            placeholder="Recipient"
            width="w-[125px]"
            sortBy={["name:asc"]}
          />
          <RefinementListCombobox
            attribute="province"
            placeholder="Province"
            width="w-[120px]"
          />
          <RefinementListCombobox
            attribute="country"
            placeholder="Country"
            width="w-[115px]"
            sortBy={["name:asc"]}
          />
          <RefinementListCombobox
            attribute="program"
            placeholder="Program"
            width="w-[208px]"
            sortBy={["name:asc"]}
          />
          <RefinementListCombobox
            attribute="award_type"
            placeholder="Type"
            width="w-[100px]"
            popoverWidth="w-[200px]"
            sortBy={["name:asc"]}
          />
        </div>
      </div>

      <IndividualRefinementChips />

      <div className="px-4">
        <div className="flex flex-col gap-2 mt-4">
          <SearchErrorBanner
            status={status}
            error={error}
            onRetry={handleRetry}
            className="mb-2"
          />

          {isSearchActive ? (
            <>
              {/* --- Results Header Area --- */}
              <div className="flex flex-wrap justify-between items-center mb-4 gap-y-2 border-b border-charcoal-200 pb-4">
                <div className="flex items-center h-9">
                  <span className="text-lg font-semibold">
                    {errorState.isVisible
                      ? "Results"
                      : `Results (${totalHits.toLocaleString("en-CA")})`}
                  </span>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <div className="flex items-center mr-2">
                    <span className="text-sm text-foreground mr-2 shrink-0">
                      Order By:
                    </span>
                    <Select
                      value={currentSortValueForSelect}
                      onValueChange={handleSortChange}
                    >
                      <SelectTrigger className="w-45 h-9 text-sm">
                        <SelectValue placeholder="Relevance" />
                      </SelectTrigger>
                      <SelectContent>
                        {SORT_OPTIONS.map((option) => (
                          <SelectItem key={option.value} value={option.value}>
                            {option.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  {!errorState.isVisible && totalHits > 0 && (
                    <DownloadResultsButton />
                  )}

                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="outline" size="sm" className="h-9">
                        <Share className="h-4 w-4 mr-2" />
                        <span className="hidden sm:inline">Share</span>
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => shareOnPlatform("x")}>
                        <X className="mr-2 h-4 w-4" />
                        <span>Share on X</span>
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onClick={() => shareOnPlatform("facebook")}
                      >
                        <Facebook className="mr-2 h-4 w-4" />
                        <span>Share on Facebook</span>
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onClick={() => shareOnPlatform("linkedin")}
                      >
                        <Linkedin className="mr-2 h-4 w-4" />
                        <span>Share on LinkedIn</span>
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={handleCopyLink}>
                        <Copy className="mr-2 h-4 w-4" />
                        <span>{copyStatus}</span>
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>

                  <div className="border-l border-charcoal-200 pl-2 ml-2 h-6 hidden sm:block"></div>

                  <div className="flex rounded-md overflow-hidden border border-foreground">
                    <Button
                      variant={viewMode === "table" ? "secondary" : "ghost"}
                      className={cn(
                        "h-9 rounded-none",
                        viewMode === "table" &&
                          "bg-charcoal-200 text-charcoal-1000",
                      )}
                      size="sm"
                      onClick={() => setViewMode("table")}
                    >
                      Table
                    </Button>
                    <Button
                      variant={viewMode === "cards" ? "secondary" : "ghost"}
                      className={cn(
                        "h-9 rounded-none",
                        viewMode === "cards" &&
                          "bg-charcoal-200 text-charcoal-1000",
                      )}
                      size="sm"
                      onClick={() => setViewMode("cards")}
                    >
                      Cards
                    </Button>
                  </div>
                </div>
              </div>
              {/* --- End Results Header Area --- */}

              {!errorState.isVisible && <SearchInsightsBar />}

              {!errorState.isVisible && !isLoading && totalHits === 0 && (
                <div className="text-center my-8 text-foreground">
                  <p>No results found matching your search.</p>
                </div>
              )}

              {!errorState.isVisible &&
                (viewMode === "table" ? (
                  <ResultsTable />
                ) : (
                  <Hits hitComponent={HitCard} />
                ))}

              {!errorState.isVisible && totalHits > 0 && (
                <div className="flex justify-center items-center gap-4 mt-6">
                  <Pagination
                    classNames={{
                      root: "flex list-none p-0",
                      list: "flex list-none p-0 items-center",
                      item: "mx-1",
                      link: "block px-3 py-1 border border-charcoal-300 rounded-md hover:bg-linen-200 text-charcoal-1000",
                      selectedItem: "bg-primary text-background border-primary",
                      disabledItem: "opacity-50 cursor-not-allowed",
                      previousPageItem: "mr-2",
                      nextPageItem: "ml-2",
                    }}
                  />
                  <HitsPerPage
                    items={[
                      { label: "10 per page", value: 10 },
                      { label: "25 per page", value: 25, default: true },
                      { label: "50 per page", value: 50 },
                      { label: "100 per page", value: 100 },
                    ]}
                    classNames={{
                      root: "flex items-center",
                      select:
                        "h-9 px-3 py-1 border border-charcoal-300 rounded-md bg-background text-charcoal-1000 text-sm cursor-pointer hover:bg-linen-200",
                    }}
                  />
                </div>
              )}
            </>
          ) : (
            <div className="flex justify-center text-center mt-8">
              <H3>
                Not sure where to start? Try searching for:
                <br />{" "}
                <a
                  className="underline link"
                  href="?records%5Bquery%5D=Management%20Consulting&records%5BrefinementList%5D%5Bfiscal_year%5D%5B0%5D=2024-2025&records%5BrefinementList%5D%5Bfiscal_year%5D%5B1%5D=2020-2021&records%5BrefinementList%5D%5Bfiscal_year%5D%5B2%5D=2023-2024&records%5BrefinementList%5D%5Bfiscal_year%5D%5B3%5D=2021-2022&records%5BrefinementList%5D%5Bfiscal_year%5D%5B4%5D=2022-2023"
                >
                  &lsquo;Management Consulting&rsquo; since 2020
                </a>{" "}
                or{" "}
                <a href="?records%5Bquery%5D=Wine" className="underline link">
                  &lsquo;Wine&rsquo;
                </a>
              </H3>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

// --- Main Search Component ---
export default function Search() {
  const routing = useMemo(
    () => ({
      stateMapping: createSearchStateMapping(MAIN_INDEX_NAME),
    }),
    [],
  );

  return (
    <InstantSearch
      searchClient={searchClient}
      indexName={mainIndexName}
      routing={routing}
      future={{
        preserveSharedStateOnUnmount: true,
      }}
    >
      <SearchControls />
    </InstantSearch>
  );
}
