import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";

interface RawSankeyNode {
  name?: string;
  displayName?: string;
  amount?: number;
  children?: RawSankeyNode[];
}

interface RawSankeyFile {
  total: unknown;
  spending: unknown;
  revenue: unknown;
  spending_data: RawSankeyNode;
  revenue_data: RawSankeyNode;
}

interface RawMinistry {
  name: unknown;
  slug: unknown;
  totalSpending: unknown;
  percentage?: unknown;
  subcategories?: Array<{
    name: unknown;
    totalSpending: unknown;
  }>;
}

interface RawSummaryFile {
  name: unknown;
  financialYear: unknown;
  totalProvincialSpending: unknown;
  totalEmployees?: unknown;
  budgetBalance?: unknown;
  ministries?: RawMinistry[];
}

const DATA_ROOT = path.join(process.cwd(), "data");
const MAX_REL_DRIFT = 0.001; // 0.1%

function findJurisdictionDirs(root: string): string[] {
  const dirs: string[] = [];

  function walk(dir: string) {
    if (!fs.existsSync(dir)) return;
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    const hasSummary = entries.some(
      (entry) => entry.isFile() && entry.name === "summary.json",
    );
    const hasSankey = entries.some(
      (entry) => entry.isFile() && entry.name === "sankey.json",
    );
    if (hasSummary && hasSankey) {
      dirs.push(dir);
      return;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        walk(path.join(dir, entry.name));
      }
    }
  }

  walk(path.join(root, "provincial"));
  walk(path.join(root, "municipal"));
  return dirs.sort();
}

function sumLeaves(node: RawSankeyNode): number {
  if (Array.isArray(node.children) && node.children.length > 0) {
    return node.children.reduce((acc, child) => acc + sumLeaves(child), 0);
  }
  return typeof node.amount === "number" ? node.amount : 0;
}

function findInternalNodeAmountViolations(
  node: RawSankeyNode,
  trail = "",
): string[] {
  const label = trail
    ? `${trail} > ${node.name ?? node.displayName ?? "unnamed"}`
    : (node.name ?? node.displayName ?? "root");
  const violations: string[] = [];
  if (Array.isArray(node.children) && node.children.length > 0) {
    if (typeof node.amount === "number" && node.amount !== 0) {
      violations.push(`${label} has non-zero amount ${node.amount}`);
    }
    for (const child of node.children) {
      violations.push(...findInternalNodeAmountViolations(child, label));
    }
  } else if (typeof node.amount !== "number" || !Number.isFinite(node.amount)) {
    violations.push(`${label} leaf missing finite numeric amount`);
  }
  return violations;
}

function relativeDrift(actual: number, expected: number): number {
  if (expected === 0) return actual === 0 ? 0 : 1;
  return Math.abs(actual - expected) / Math.abs(expected);
}

const jurisdictionDirs = findJurisdictionDirs(DATA_ROOT);

describe("Jurisdiction budget data reconciliation", () => {
  it("discovers provincial and municipal jurisdiction datasets", () => {
    expect(jurisdictionDirs.length).toBeGreaterThanOrEqual(8);
  });

  for (const dir of jurisdictionDirs) {
    const relPath = path.relative(process.cwd(), dir);

    describe(relPath, () => {
      const summary = JSON.parse(
        fs.readFileSync(path.join(dir, "summary.json"), "utf8"),
      ) as RawSummaryFile;
      const sankey = JSON.parse(
        fs.readFileSync(path.join(dir, "sankey.json"), "utf8"),
      ) as RawSankeyFile;

      it("uses finite numeric totals without stringified figures", () => {
        expect(typeof summary.totalProvincialSpending).toBe("number");
        expect(Number.isFinite(summary.totalProvincialSpending)).toBe(true);
        expect(summary.totalProvincialSpending as number).toBeGreaterThan(0);

        if (
          summary.totalEmployees !== undefined &&
          summary.totalEmployees !== null
        ) {
          expect(typeof summary.totalEmployees).toBe("number");
          expect(Number.isFinite(summary.totalEmployees)).toBe(true);
          expect(summary.totalEmployees as number).toBeGreaterThan(0);
        }

        expect(typeof sankey.spending).toBe("number");
        expect(typeof sankey.revenue).toBe("number");
        expect(typeof sankey.total).toBe("number");
        expect(sankey.spending as number).toBeGreaterThan(0);
        expect(sankey.revenue as number).toBeGreaterThan(0);
        expect(sankey.total as number).toBeGreaterThan(0);
      });

      it("has valid Sankey trees with leaf-only amounts matching top-level totals", () => {
        expect(findInternalNodeAmountViolations(sankey.spending_data)).toEqual(
          [],
        );
        expect(findInternalNodeAmountViolations(sankey.revenue_data)).toEqual(
          [],
        );

        const spendingLeaves = sumLeaves(sankey.spending_data);
        const revenueLeaves = sumLeaves(sankey.revenue_data);
        const sankeySpending = sankey.spending as number;
        const sankeyRevenue = sankey.revenue as number;
        const sankeyTotal = sankey.total as number;

        expect(relativeDrift(spendingLeaves, sankeySpending)).toBeLessThan(
          MAX_REL_DRIFT,
        );
        expect(relativeDrift(revenueLeaves, sankeyRevenue)).toBeLessThan(
          MAX_REL_DRIFT,
        );
        expect(
          relativeDrift(sankeyTotal, Math.max(sankeyRevenue, sankeySpending)),
        ).toBeLessThan(MAX_REL_DRIFT);
      });

      it("reconciles summary.json totals and ministries against sankey.json", () => {
        const summarySpending = summary.totalProvincialSpending as number;
        const sankeySpending = sankey.spending as number;
        const sankeyRevenue = sankey.revenue as number;

        expect(relativeDrift(summarySpending, sankeySpending)).toBeLessThan(
          MAX_REL_DRIFT,
        );

        if (
          Array.isArray(summary.ministries) &&
          summary.ministries.length > 0
        ) {
          let ministriesSum = 0;
          let percentageSum = 0;
          let hasPercentages = false;

          for (const ministry of summary.ministries) {
            expect(typeof ministry.name).toBe("string");
            expect((ministry.name as string).length).toBeGreaterThan(0);
            expect(typeof ministry.slug).toBe("string");
            expect(typeof ministry.totalSpending).toBe("number");
            expect(Number.isFinite(ministry.totalSpending)).toBe(true);

            const ministryTotal = ministry.totalSpending as number;
            ministriesSum += ministryTotal;

            if (typeof ministry.percentage === "number") {
              hasPercentages = true;
              percentageSum += ministry.percentage;
            }

            if (
              Array.isArray(ministry.subcategories) &&
              ministry.subcategories.length > 0
            ) {
              const subSum = ministry.subcategories.reduce((acc, sub) => {
                expect(typeof sub.totalSpending).toBe("number");
                return acc + (sub.totalSpending as number);
              }, 0);
              expect(relativeDrift(subSum, ministryTotal)).toBeLessThan(
                MAX_REL_DRIFT,
              );
            }
          }

          expect(relativeDrift(ministriesSum, summarySpending)).toBeLessThan(
            MAX_REL_DRIFT,
          );
          if (hasPercentages) {
            expect(Math.abs(percentageSum - 100)).toBeLessThan(0.25);
          }
        }

        if (typeof summary.budgetBalance === "number") {
          const expectedBalance = sankeyRevenue - sankeySpending;
          expect(
            Math.abs(summary.budgetBalance - expectedBalance),
          ).toBeLessThan(0.005);
        }
      });
    });
  }
});
