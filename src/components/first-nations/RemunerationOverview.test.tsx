import React from "react";
import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { BandRemunerationSummary } from "@/lib/supabase/remuneration";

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
  BandCard,
  REMUNERATION_PAGE_SIZE,
  RemunerationOverview,
  filterAndSortRemunerationSummaries,
} from "./RemunerationOverview";
import { paginateItems } from "./pagination";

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

function createSyntheticSummaries(
  bandCount: number,
  yearsCount: number,
): BandRemunerationSummary[] {
  const rows: BandRemunerationSummary[] = [];
  for (let b = 0; b < bandCount; b++) {
    const num = String(b + 1).padStart(4, "0");
    const province = PROVINCES[b % PROVINCES.length];
    for (let y = 0; y < yearsCount; y++) {
      const year = 2012 + y;
      rows.push({
        bcid: `ISC_${num}`,
        band_name: `Synthetic First Nation ${num}`,
        province,
        fiscal_year_end: year,
        validation_status: "valid",
        confidence_score: 0.99,
        is_audited: true,
        auditor_name: "MNP LLP",
        officials_count: 8,
        total_remuneration: 650_000 + b * 1_000 + y * 500,
        total_compensation: 550_000 + b * 800 + y * 400,
        total_expenses: 100_000 + b * 200 + y * 100,
        chief_total: 120_000,
        chief_compensation: 100_000,
        chief_name: `Chief Person ${num}`,
        avg_councillor_total: 75_000,
        pop_on_reserve_total: 500 + (b % 5000),
        pop_total: 1000 + (b % 8000),
        remuneration_per_capita_on_reserve: 500,
        remuneration_per_capita_total: 250,
        compensation_per_capita_on_reserve: 400,
        compensation_per_capita_total: 200,
        source_pdf_r2_path: `financial_statements/ISC_${num}/${year}/source/remuneration.pdf`,
      });
    }
  }
  return rows;
}

describe("RemunerationOverview", () => {
  it("cuts initial SSR HTML by >85% vs unoptimized 100-row dual-view baseline on 600 bands x 14 years", () => {
    const summaries = createSyntheticSummaries(600, 14);
    const html = renderToStaticMarkup(
      React.createElement(RemunerationOverview, {
        summaries,
        lang: "en",
      }),
    );

    const optimizedBytes = Buffer.byteLength(html, "utf8");
    // Measured baseline before optimization (100 mobile cards + 100 desktop rows with inline SVGs): 404,154 bytes
    const legacyBaselineBytes = 404_154;
    const reductionRatio = 1 - optimizedBytes / legacyBaselineBytes;

    expect(reductionRatio).toBeGreaterThan(0.85);

    // Renders single desktop table with 1 header row + 50 data rows
    const trMatches = html.match(/<tr[\s>]/g) ?? [];
    expect(trMatches).toHaveLength(REMUNERATION_PAGE_SIZE + 1);

    // No duplicate mobile card view rendered in SSR HTML
    expect(html).not.toContain("Show individual entries");
    expect(html).not.toContain("md:hidden");

    // 50 band links + 50 PDF links = 100 anchors (down from 400 in baseline)
    const linkMatches = html.match(/<a /g) ?? [];
    expect(linkMatches).toHaveLength(REMUNERATION_PAGE_SIZE * 2);

    // Pagination + Show more controls reflect full 8,400-row dataset
    expect(html).toContain("8400 First Nations with remuneration data");
    expect(html).toContain('aria-label="Pagination"');
    expect(html).toContain(`1–${REMUNERATION_PAGE_SIZE} of 8400`);
    expect(html).toContain(
      `Show more (${8400 - REMUNERATION_PAGE_SIZE} remaining)`,
    );

    // SVG sprite IDs are URL-fragment safe (alphanumeric/hyphen/underscore only)
    const symbolIds = Array.from(
      html.matchAll(/<symbol id="([^"]+)"/g),
      (m) => m[1],
    );
    expect(symbolIds).toHaveLength(2);
    for (const id of symbolIds) {
      expect(id).toMatch(/^[a-zA-Z0-9_-]+$/);
      expect(html).toContain(`href="#${id}"`);
    }
  });

  it("renders mobile BandCard cleanly", () => {
    const [band] = createSyntheticSummaries(1, 1);
    const cardHtml = renderToStaticMarkup(
      React.createElement(BandCard, {
        band,
        lang: "en",
        iconIds: { chevronRightId: "test-cr", fileTextId: "test-ft" },
      }),
    );

    expect(cardHtml).toContain("Synthetic First Nation 0001");
    expect(cardHtml).toContain("Chief: Chief Person 0001");
    expect(cardHtml).toContain("Alberta");
    expect(cardHtml).toContain("Source PDF");
    expect(cardHtml).toContain("Show individual entries");
    expect(cardHtml).toContain('aria-expanded="false"');
  });

  it("searches, filters, sorts, and paginates across all 8,400 rows", () => {
    const summaries = createSyntheticSummaries(600, 14);

    // Search by chief name finds all 14 fiscal years for band 0600
    const chiefMatches = filterAndSortRemunerationSummaries(summaries, {
      searchQuery: "chief person 0600",
      selectedProvince: "",
      selectedYear: "",
      sortKey: "fiscal_year_end",
      sortDirection: "desc",
    });
    expect(chiefMatches).toHaveLength(14);
    expect(chiefMatches[0].fiscal_year_end).toBe(2025);
    expect(chiefMatches[13].fiscal_year_end).toBe(2012);

    // Filter by province + year
    const filtered = filterAndSortRemunerationSummaries(summaries, {
      searchQuery: "",
      selectedProvince: "ON",
      selectedYear: "2024",
      sortKey: "band_name",
      sortDirection: "asc",
    });
    expect(filtered).toHaveLength(50);
    expect(
      filtered.every((r) => r.province === "ON" && r.fiscal_year_end === 2024),
    ).toBe(true);
    expect(
      filtered[0].band_name.localeCompare(filtered[49].band_name),
    ).toBeLessThan(0);

    // Paginate full 8,400 rows + Show more expansion
    const page1 = paginateItems(summaries, 1, REMUNERATION_PAGE_SIZE);
    expect(page1.totalPages).toBe(8400 / REMUNERATION_PAGE_SIZE);
    expect(page1.items).toHaveLength(REMUNERATION_PAGE_SIZE);

    const expanded = paginateItems(summaries, 1, REMUNERATION_PAGE_SIZE, {
      extraItems: REMUNERATION_PAGE_SIZE,
    });
    expect(expanded.items).toHaveLength(REMUNERATION_PAGE_SIZE * 2);
    expect(expanded.endIndex).toBe(REMUNERATION_PAGE_SIZE * 2);

    const lastPage = paginateItems(
      summaries,
      page1.totalPages,
      REMUNERATION_PAGE_SIZE,
    );
    expect(lastPage.items).toHaveLength(REMUNERATION_PAGE_SIZE);
    expect(lastPage.endIndex).toBe(8400);
  });
});
