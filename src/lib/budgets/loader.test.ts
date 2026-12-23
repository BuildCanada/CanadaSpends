import { beforeEach, describe, expect, it } from "vitest";
import {
  clearBudgetCache,
  getFederalBudgetSnapshot,
  getJurisdictionByKey,
  getRawJurisdictionSankey,
  loadAllJurisdictions,
  toCsv,
  validateAllJurisdictions,
} from "./loader";

describe("getFederalBudgetSnapshot", () => {
  it("returns the normalized FY 2023-24 federal snapshot with reconciled totals", () => {
    const federal = getFederalBudgetSnapshot();

    expect(federal.id).toBe("federal/canada/2024");
    expect(federal.level).toBe("federal");
    expect(federal.province).toBe("canada");
    expect(federal.slug).toBe("canada");
    expect(federal.year).toBe("2024");
    expect(federal.financialYear).toBe("2023-24");
    expect(federal.webPath).toBe("/federal/spending");
    expect(federal.sourceUrl).toMatch(/^https:\/\//);
    expect(federal.spendingBillions).toBeCloseTo(513.94, 4);
    expect(federal.revenueBillions).toBeCloseTo(459.53, 4);
    expect(federal.surplusDeficitBillions).toBeCloseTo(-54.41, 4);
    expect(federal.populationSource).toBe("statcan_2024");
    expect(federal.population).toBeGreaterThan(40_000_000);
    expect(federal.perCapitaSpendingCad).toBeGreaterThan(10_000);
    expect(federal.debtInterestBillions).toBeCloseTo(47.27, 4);
    expect(federal.debtInterestShareOfRevenuePct).toBeCloseTo(10.29, 2);

    const deptSum = federal.departments.reduce(
      (acc, d) => acc + d.amountBillions,
      0,
    );
    const revSum = federal.revenueStreams.reduce(
      (acc, r) => acc + r.amountBillions,
      0,
    );
    expect(deptSum).toBeCloseTo(federal.spendingBillions, 2);
    expect(revSum).toBeCloseTo(federal.revenueBillions, 2);
  });
});

describe("loadAllJurisdictions", () => {
  beforeEach(() => {
    clearBudgetCache();
  });

  it("loads federal and discovered jurisdictions sorted by level, slug, and descending year", () => {
    const all = loadAllJurisdictions();
    expect(all.length).toBeGreaterThan(1);
    expect(all[0]?.level).toBe("federal");

    const provincial = all.filter((j) => j.level === "provincial");
    expect(provincial.length).toBeGreaterThanOrEqual(3);

    // Verify deterministic sort order within provincial entries
    for (let i = 1; i < provincial.length; i += 1) {
      const prev = provincial[i - 1];
      const curr = provincial[i];
      if (prev.slug === curr.slug) {
        expect(Number(prev.year)).toBeGreaterThanOrEqual(Number(curr.year));
      } else {
        expect(prev.slug.localeCompare(curr.slug)).toBeLessThan(0);
      }
    }
  });

  it("supports includeFederal, level, province, year, and latestOnly filters", () => {
    const withoutFederal = loadAllJurisdictions({ includeFederal: false });
    expect(withoutFederal.every((j) => j.level !== "federal")).toBe(true);

    const federalOnly = loadAllJurisdictions({ level: "federal" });
    expect(federalOnly).toHaveLength(1);
    expect(federalOnly[0]?.slug).toBe("canada");

    const ontarioAll = loadAllJurisdictions({ province: "ONTARIO" });
    expect(ontarioAll.length).toBeGreaterThanOrEqual(2);
    expect(ontarioAll.every((j) => j.province === "ontario")).toBe(true);

    const only2025 = loadAllJurisdictions({ year: "2025" });
    expect(only2025.length).toBeGreaterThan(0);
    expect(only2025.every((j) => j.year === "2025")).toBe(true);

    const latest = loadAllJurisdictions({ latestOnly: true });
    const keys = latest.map((j) => `${j.level}:${j.province}:${j.slug}`);
    expect(new Set(keys).size).toBe(keys.length);

    const latestOntario = latest.find(
      (j) => j.level === "provincial" && j.slug === "ontario",
    );
    expect(latestOntario?.year).toBe("2025");
  });

  it("reuses cached array until clearBudgetCache is called", () => {
    const first = loadAllJurisdictions();
    const second = loadAllJurisdictions();
    expect(second).toBe(first);

    clearBudgetCache();
    const third = loadAllJurisdictions();
    expect(third).not.toBe(first);
    expect(third).toEqual(first);
  });
});

describe("getJurisdictionByKey and getRawJurisdictionSankey", () => {
  beforeEach(() => {
    clearBudgetCache();
  });

  it("resolves latest year by default and supports specific year or financialYear", () => {
    const latestOntario = getJurisdictionByKey("provincial", "ontario");
    expect(latestOntario?.year).toBe("2025");

    const ontario2024 = getJurisdictionByKey("provincial", "ONTARIO", "2024");
    expect(ontario2024?.year).toBe("2024");
    expect(ontario2024?.financialYear).toBe("2023-24");

    const ontarioByFY = getJurisdictionByKey(
      "provincial",
      "ontario",
      "2023-24",
    );
    expect(ontarioByFY?.year).toBe("2024");

    const federal = getJurisdictionByKey("federal", "canada");
    expect(federal?.id).toBe("federal/canada/2024");
  });

  it("returns null for unknown jurisdiction or unmatched year", () => {
    expect(getJurisdictionByKey("provincial", "does-not-exist")).toBeNull();
    expect(getJurisdictionByKey("provincial", "ontario", "1999")).toBeNull();
  });

  it("loads raw sankey data for non-federal jurisdictions and returns null for federal/unknown", () => {
    const bcSankey = getRawJurisdictionSankey(
      "provincial",
      "british-columbia",
      "2025",
    );
    expect(bcSankey).not.toBeNull();
    expect(bcSankey?.spending).toBeGreaterThan(70);
    expect(bcSankey?.spending_data.children?.length).toBeGreaterThan(0);

    expect(getRawJurisdictionSankey("federal", "canada")).toBeNull();
    expect(
      getRawJurisdictionSankey("provincial", "unknown-province"),
    ).toBeNull();
  });
});

describe("validateAllJurisdictions", () => {
  beforeEach(() => {
    clearBudgetCache();
  });

  it("validates every discovered provincial and municipal dataset in data/", () => {
    const nonFederalCount = loadAllJurisdictions({
      includeFederal: false,
    }).length;
    const reports = validateAllJurisdictions();

    expect(reports).toHaveLength(nonFederalCount);
    for (const report of reports) {
      expect(report.id).toMatch(/^(provincial|municipal)\//);
      expect(report.path).toContain("data");
      expect(report.checks.length).toBeGreaterThan(0);
      expect(report.errorCount).toBe(
        report.checks.filter((c) => c.severity === "error").length,
      );
      expect(report.warningCount).toBe(
        report.checks.filter((c) => c.severity === "warn").length,
      );
      expect(report.ok).toBe(report.errorCount === 0);
    }
  });

  it("applies stricter rules when strict mode is enabled", () => {
    const defaultReports = validateAllJurisdictions();
    const strictReports = validateAllJurisdictions({ strict: true });

    expect(strictReports).toHaveLength(defaultReports.length);
    const defaultErrors = defaultReports.reduce(
      (acc, r) => acc + r.errorCount,
      0,
    );
    const strictErrors = strictReports.reduce(
      (acc, r) => acc + r.errorCount,
      0,
    );
    expect(strictErrors).toBeGreaterThanOrEqual(defaultErrors);
  });
});

describe("toCsv", () => {
  it("serializes rows using inferred columns or explicit column order", () => {
    const rows = [
      { id: "ontario", spending: 227.251, notes: "clean" },
      { id: "alberta", spending: 74.149, notes: null },
    ];

    expect(toCsv(rows)).toBe(
      "id,spending,notes\nontario,227.251,clean\nalberta,74.149,\n",
    );
    expect(toCsv(rows, ["notes", "id"])).toBe(
      "notes,id\nclean,ontario\n,alberta\n",
    );
  });

  it("handles empty row arrays with and without explicit columns", () => {
    expect(toCsv([])).toBe("");
    expect(toCsv([], ["id", "spending"])).toBe("id,spending\n");
  });

  it("enforces RFC 4180 quoting and double-quote escaping for commas, quotes, and newlines", () => {
    const rows = [
      {
        "Department, Name": 'Children, "Youth" & Family',
        description: "Line 1\nLine 2",
        crlf: "Win\r\nBreak",
        empty: undefined,
      },
    ];

    const csv = toCsv(rows);
    expect(csv).toBe(
      '"Department, Name",description,crlf,empty\n' +
        '"Children, ""Youth"" & Family","Line 1\nLine 2","Win\r\nBreak",\n',
    );
  });
});
