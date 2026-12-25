import React from "react";
import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { Remuneration } from "@/lib/supabase/types";

vi.mock("@lingui/react/macro", () => ({
  Trans: ({ children }: { children?: React.ReactNode }) =>
    React.createElement(React.Fragment, null, children),
}));

import { RemunerationTable } from "./RemunerationTable";

describe("RemunerationTable", () => {
  it("renders empty state when entries are empty", () => {
    const emptyData: Remuneration = {
      first_nation_name: "Test First Nation",
      fiscal_year_end: "2024",
      is_audited: true,
      columns: [],
      entries: [],
    };

    const html = renderToStaticMarkup(
      React.createElement(RemunerationTable, { data: emptyData }),
    );
    expect(html).toContain("No remuneration data available.");
  });

  it("renders remuneration and collective expense sections with subtotals, grand total, and audit note", () => {
    const data: Remuneration = {
      first_nation_name: "Test First Nation",
      fiscal_year_end: "2024",
      is_audited: true,
      auditor_name: "MNP LLP",
      columns: [
        {
          header: "Salary (1)",
          category: "remuneration",
          normalized_key: "salary",
        },
        {
          header: "Travel (2)",
          category: "expenses",
          normalized_key: "travel",
        },
      ],
      entries: [
        {
          name: "Chief Alice",
          position: "Chief",
          months: 12,
          values: { salary: 95000, travel: 5000 },
          row_total: 100000,
          is_collective_expense: false,
        },
        {
          name: "Council Travel Pool",
          position: "Collective Travel",
          values: { salary: 0, travel: 25000 },
          row_total: 25000,
          is_collective_expense: true,
        },
      ],
    };

    const html = renderToStaticMarkup(
      React.createElement(RemunerationTable, { data }),
    );

    // Strips footnote numbers from headers
    expect(html).toContain(">Salary<");
    expect(html).toContain(">Travel<");
    expect(html).not.toContain("Salary (1)");

    // Renders both sections, subtotals, grand total, and audit note
    expect(html).toContain("Chief Alice");
    expect(html).toContain("Subtotal - Remuneration");
    expect(html).toContain("Subtotal - Expenses");
    expect(html).toContain("Grand Total");
    expect(html).toContain("$125,000");
    expect(html).toContain("This schedule has been audited.");
    expect(html).toContain("MNP LLP");
  });
});
