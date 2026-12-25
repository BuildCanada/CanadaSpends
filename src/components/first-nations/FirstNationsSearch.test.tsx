import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { FirstNationInfo } from "@/lib/supabase/types";

vi.mock("@lingui/react/macro", () => ({
  Trans: ({ children }: { children?: React.ReactNode }) =>
    React.createElement(React.Fragment, null, children),
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...props
  }: {
    href: string;
    children?: React.ReactNode;
    [key: string]: unknown;
  }) => React.createElement("a", { href, ...props }, children),
}));

import {
  FIRST_NATIONS_PAGE_SIZE,
  FirstNationCard,
  FirstNationRow,
  FirstNationsSearch,
  filterAndSortFirstNations,
} from "./FirstNationsSearch";
import {
  MOBILE_MEDIA_QUERY,
  getMobileSnapshot,
  getVisiblePageNumbers,
  paginateItems,
  subscribeToMobileMediaQuery,
} from "./pagination";

const PROVINCES = [
  "AB",
  "BC",
  "MB",
  "NB",
  "NL",
  "NS",
  "NT",
  "ON",
  "PE",
  "QC",
  "SK",
  "YT",
];
const YEARS = Array.from({ length: 14 }, (_, i) => String(2012 + i));

function createSyntheticFirstNations(count: number): FirstNationInfo[] {
  return Array.from({ length: count }, (_, idx) => {
    const num = String(idx + 1).padStart(4, "0");
    const province = PROVINCES[idx % PROVINCES.length];
    const availableChunkTypes: Record<string, string[]> = {};
    for (const year of YEARS) {
      availableChunkTypes[year] = [
        "statement_of_operations",
        "statement_of_financial_position",
        "remuneration",
      ];
    }

    return {
      bcid: `ISC_${num}`,
      name: `Synthetic First Nation ${num}`,
      province,
      availableYears: [...YEARS].reverse(),
      availableChunkTypes,
      populationYear: 2024,
      populationOnReserve: 500 + ((idx * 37) % 5000),
      populationRegistered: 1000 + ((idx * 53) % 8000),
    };
  });
}

describe("FirstNationsSearch", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("cuts initial SSR HTML by >85% on 600 bands x 14 years and avoids duplicate mobile+desktop markup", () => {
    const bands = createSyntheticFirstNations(600);

    // Measure unoptimized dual-view full-list SSR (all 600 mobile cards + all 600 desktop rows)
    const legacyDualViewHtml = renderToStaticMarkup(
      React.createElement(
        React.Fragment,
        null,
        React.createElement(
          "div",
          { className: "md:hidden flex flex-col gap-3" },
          bands.map((band) =>
            React.createElement(FirstNationCard, {
              key: band.bcid,
              firstNation: band,
              lang: "en",
              displayYears: YEARS,
            }),
          ),
        ),
        React.createElement(
          "table",
          null,
          React.createElement(
            "tbody",
            null,
            bands.map((band) =>
              React.createElement(FirstNationRow, {
                key: band.bcid,
                firstNation: band,
                lang: "en",
                displayYears: YEARS,
              }),
            ),
          ),
        ),
      ),
    );

    const optimizedHtml = renderToStaticMarkup(
      React.createElement(FirstNationsSearch, {
        firstNations: bands,
        lang: "en",
      }),
    );

    const legacyBytes = Buffer.byteLength(legacyDualViewHtml, "utf8");
    const optimizedBytes = Buffer.byteLength(optimizedHtml, "utf8");
    const reductionRatio = 1 - optimizedBytes / legacyBytes;

    expect(legacyBytes).toBeGreaterThan(8_000_000);
    expect(reductionRatio).toBeGreaterThan(0.85);
    expect(reductionRatio).toBeGreaterThan(0.94);

    // Single desktop table view only on SSR: 1 thead row + 50 tbody rows
    const trMatches = optimizedHtml.match(/<tr[\s>]/g) ?? [];
    expect(trMatches).toHaveLength(FIRST_NATIONS_PAGE_SIZE + 1);

    // No duplicate mobile card markup rendered in SSR HTML
    expect(optimizedHtml).not.toContain("Available Data:");
    expect(optimizedHtml).not.toContain("md:hidden");

    // Band 1 is linked once (not duplicated across mobile + desktop)
    const band1Links =
      optimizedHtml.match(/href="\/en\/first-nations\/ISC_0001"/g) ?? [];
    expect(band1Links).toHaveLength(1);

    // Band 51 is excluded from page 1 SSR HTML
    expect(optimizedHtml).not.toContain("Synthetic First Nation 0051");

    // Pagination controls & counts are present
    expect(optimizedHtml).toContain("600 First Nations with financial data");
    expect(optimizedHtml).toContain('aria-label="Pagination"');
    expect(optimizedHtml).toContain("1–50 of 600");
    expect(optimizedHtml).toContain('aria-current="page"');
    expect(optimizedHtml).toContain("Show all (600)");
  });

  it("hides pagination when dataset fits on a single page", () => {
    const bands = createSyntheticFirstNations(12);
    const html = renderToStaticMarkup(
      React.createElement(FirstNationsSearch, {
        firstNations: bands,
        lang: "en",
      }),
    );

    expect(html).not.toContain('aria-label="Pagination"');
    expect(html).toContain("Synthetic First Nation 0012");
  });

  it("renders mobile card view cleanly including sub-band and self-governed status", () => {
    const subBand: FirstNationInfo = {
      bcid: "ISC_9001",
      name: "Sub Band Nation",
      province: "BC",
      availableYears: ["2024"],
      availableChunkTypes: {
        "2024": ["statement_of_operations", "remuneration"],
      },
      populationYear: 2024,
      populationOnReserve: 320,
      isSubBand: true,
      parentBandBcid: "ISC_0001",
      parentBandName: "Parent Nation",
    };

    const selfGovBand: FirstNationInfo = {
      bcid: "ISC_9002",
      name: "Self Governing Nation",
      province: "YT",
      availableYears: [],
      availableChunkTypes: {},
      isSelfGoverned: true,
      membershipAuthority: "Yukon Umbrella Agreement",
    };

    const subCardHtml = renderToStaticMarkup(
      React.createElement(FirstNationCard, {
        firstNation: subBand,
        lang: "en",
        displayYears: ["2023", "2024"],
      }),
    );
    expect(subCardHtml).toContain("Sub Band Nation");
    expect(subCardHtml).toContain("British Columbia");
    expect(subCardHtml).toContain("Available Data:");
    expect(subCardHtml).toContain('href="/en/first-nations/ISC_9001/2024"');
    expect(subCardHtml).toContain(
      'href="/en/first-nations/ISC_9001/2024#remuneration"',
    );
    expect(subCardHtml).toContain('href="/en/first-nations/ISC_0001"');
    expect(subCardHtml).toContain("Parent Nation");

    const selfGovHtml = renderToStaticMarkup(
      React.createElement(FirstNationCard, {
        firstNation: selfGovBand,
        lang: "en",
        displayYears: ["2024"],
      }),
    );
    expect(selfGovHtml).toContain("Yukon Umbrella Agreement");
    expect(selfGovHtml).toContain("exempt from FNFTA");

    const subRowHtml = renderToStaticMarkup(
      React.createElement(
        "table",
        null,
        React.createElement(
          "tbody",
          null,
          React.createElement(FirstNationRow, {
            firstNation: subBand,
            lang: "en",
            displayYears: ["2023", "2024", "2025"],
          }),
        ),
      ),
    );
    expect(subRowHtml).toContain("reports their financial statements under");
    expect(subRowHtml).toContain("Parent Nation");
  });

  it("searches, filters, and sorts across all 600 bands", () => {
    const bands = createSyntheticFirstNations(600);
    // Give one band a unique year to validate year filtering across the full list
    bands[599] = {
      ...bands[599],
      availableYears: ["2025", "2010"],
      populationOnReserve: 99999,
    };

    // Search finds the 600th band (case-insensitive)
    const searchResult = filterAndSortFirstNations(bands, {
      searchQuery: "nation 0600",
      selectedYear: "",
      selectedProvince: "",
      sortBy: "alphabetical",
    });
    expect(searchResult.map((b) => b.bcid)).toEqual(["ISC_0600"]);

    // Province filter covers full 600-band dataset (600 / 12 provinces = 50)
    const bcResult = filterAndSortFirstNations(bands, {
      searchQuery: "",
      selectedYear: "",
      selectedProvince: "BC",
      sortBy: "alphabetical",
    });
    expect(bcResult).toHaveLength(50);
    expect(bcResult.every((b) => b.province === "BC")).toBe(true);

    // Year filter finds bands beyond page 1
    const yearResult = filterAndSortFirstNations(bands, {
      searchQuery: "",
      selectedYear: "2010",
      selectedProvince: "",
      sortBy: "alphabetical",
    });
    expect(yearResult.map((b) => b.bcid)).toEqual(["ISC_0600"]);

    // Population sort ranks highest population first across all 600 bands
    const popResult = filterAndSortFirstNations(bands, {
      searchQuery: "",
      selectedYear: "",
      selectedProvince: "",
      sortBy: "population",
    });
    expect(popResult[0].bcid).toBe("ISC_0600");
    expect(popResult[0].populationOnReserve).toBe(99999);
    for (let i = 1; i < popResult.length; i++) {
      expect(popResult[i - 1].populationOnReserve ?? 0).toBeGreaterThanOrEqual(
        popResult[i].populationOnReserve ?? 0,
      );
    }
  });

  it("paginates all 600 bands without gaps or duplicates and supports showAll", () => {
    const bands = createSyntheticFirstNations(600);
    const seen = new Set<string>();

    for (let page = 1; page <= 12; page++) {
      const slice = paginateItems(bands, page, FIRST_NATIONS_PAGE_SIZE);
      expect(slice.totalPages).toBe(12);
      expect(slice.currentPage).toBe(page);
      expect(slice.items).toHaveLength(FIRST_NATIONS_PAGE_SIZE);
      expect(slice.startIndex).toBe((page - 1) * FIRST_NATIONS_PAGE_SIZE);
      expect(slice.endIndex).toBe(page * FIRST_NATIONS_PAGE_SIZE);
      for (const band of slice.items) {
        seen.add(band.bcid);
      }
    }

    expect(seen.size).toBe(600);

    // Clamps out-of-range page requests safely
    expect(paginateItems(bands, 99, FIRST_NATIONS_PAGE_SIZE).currentPage).toBe(
      12,
    );
    expect(paginateItems(bands, 0, FIRST_NATIONS_PAGE_SIZE).currentPage).toBe(
      1,
    );

    // Show all returns the full dataset
    const allSlice = paginateItems(bands, 3, FIRST_NATIONS_PAGE_SIZE, {
      showAll: true,
    });
    expect(allSlice.items).toHaveLength(600);
    expect(allSlice.startIndex).toBe(0);
    expect(allSlice.endIndex).toBe(600);

    // Compact page windows
    expect(getVisiblePageNumbers(1, 5)).toEqual([1, 2, 3, 4, 5]);
    expect(getVisiblePageNumbers(1, 12)).toEqual([1, 2, 3, "ellipsis", 12]);
    expect(getVisiblePageNumbers(6, 12)).toEqual([
      1,
      "ellipsis",
      5,
      6,
      7,
      "ellipsis",
      12,
    ]);
    expect(getVisiblePageNumbers(12, 12)).toEqual([1, "ellipsis", 10, 11, 12]);
  });

  it("reads and subscribes to mobile media query cleanly", () => {
    // SSR / no window defaults to false
    expect(getMobileSnapshot()).toBe(false);

    const listeners = new Set<() => void>();
    let matches = true;
    const matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches,
      media: query,
      addEventListener: (_event: string, cb: () => void) => listeners.add(cb),
      removeEventListener: (_event: string, cb: () => void) =>
        listeners.delete(cb),
    }));

    vi.stubGlobal("window", { matchMedia });

    expect(getMobileSnapshot()).toBe(true);
    expect(matchMedia).toHaveBeenCalledWith(MOBILE_MEDIA_QUERY);

    const onChange = vi.fn();
    const unsubscribe = subscribeToMobileMediaQuery(onChange);
    expect(listeners.size).toBe(1);

    matches = false;
    listeners.forEach((cb) => cb());
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(getMobileSnapshot()).toBe(false);

    unsubscribe();
    expect(listeners.size).toBe(0);
  });
});
