# CanadaSpends Budget Ingestion Pipeline

Deterministic tooling for extracting official Canadian Public Accounts figures, building validated jurisdiction datasets (`summary.json`, `sankey.json`, `README.md`), and auditing accounting reconciliation across `data/`.

## Workflow

1. **Extract candidate tables** from an official Public Accounts PDF:
   ```bash
   python3 scripts/ingest/extract-pdf-tables.py path/to/public-accounts.pdf --format markdown -o /tmp/tables.md
   ```
2. **Author a canonical manifest** (`*.canonical.json`) with exact figures in the source document's native unit (`"dollars"`, `"thousands"`, `"millions"`, or `"billions"`).
3. **Build and strictly validate** the jurisdiction directory:
   ```bash
   npx tsx scripts/ingest/build-jurisdiction.ts \
     --input path/to/quebec-2025.canonical.json \
     --out data/provincial/quebec/2025
   ```
4. **Audit the full repository** and regenerate static build metadata:
   ```bash
   npx tsx scripts/ingest/audit.ts --strict --target data/provincial/quebec/2025
   npx tsx scripts/ingest/audit.ts
   pnpm generate-statics
   ```

---

## Canonical Public Accounts Manifest Schema

All monetary values in `revenue` and `spending` use `unit`. Headline totals and debt fields default to `unit`, or may specify `totalsUnit` if cited in a different scale. `population` and `totalEmployees` are always raw headcounts.

```json
{
  "name": "Example Province",
  "level": "provincial",
  "province": "example-province",
  "slug": "example-province",
  "year": "2025",
  "financialYear": "2024-25",
  "unit": "millions",
  "source": "https://example.gov.ca/public-accounts-2024-25",
  "sources": [
    {
      "label": "Public Accounts 2024-25 — Volume I (Consolidated Financial Statements)",
      "url": "https://example.gov.ca/public-accounts-2024-25",
      "scope": "Statement of Operations, Revenue, Expenses, and Net Debt"
    }
  ],
  "reportedTotals": {
    "spending": 24500,
    "revenue": 25100,
    "surplusDeficit": 600
  },
  "population": 1500000,
  "totalEmployees": 18500,
  "netDebt": 32400,
  "totalDebt": 39100,
  "debtInterest": 1250,
  "accountingBasis": "PSAS Consolidated Summary Financial Statements",
  "revenue": [
    {
      "name": "Taxation",
      "children": [
        { "name": "Personal Income Tax", "amount": 8400 },
        { "name": "Corporate Income Tax", "amount": 3100 },
        { "name": "Sales Tax", "amount": 4900 }
      ]
    },
    { "name": "Federal Transfers", "amount": 6200 },
    { "name": "Other Revenue", "amount": 2500 }
  ],
  "spending": [
    {
      "name": "Health",
      "amount": 10200,
      "children": [
        { "name": "Hospital & Regional Care", "amount": 6800 },
        { "name": "Physician & Drug Programs", "amount": 3400 }
      ]
    },
    { "name": "Education", "amount": 5400 },
    { "name": "Social Services", "amount": 3800 },
    { "name": "Public Debt Charges", "amount": 1250 },
    { "name": "Other Ministries", "amount": 3850 }
  ],
  "notes": [
    "All figures transcribed from Table 1 (Consolidated Statement of Operations)."
  ]
}
```

Notes on canonical items:
- **Leaf node**: `{ "name": "...", "amount": 1234 }` — converted to CAD billions (`sankey.json` leaves only carry `amount`, never branch nodes, avoiding D3 hierarchy double-counting).
- **Branch node with subtotal cross-check**: providing both `amount` and `children` validates that the children sum within `<= 0.5%` of the reported subtotal before writing.
- **Municipal budgets**: set `"level": "municipal"` (or target `data/municipal/<province>/<city>/<year>`) and optionally provide `propertyTaxRevenue` (auto-detected from revenue streams if omitted).
- **Determinism**: `generatedAt` is omitted unless provided in the manifest or via `--timestamp`, ensuring byte-identical re-runs.

---

## CLI Reference

### 1. `scripts/ingest/audit.ts`

Audits provincial and municipal datasets in `data/` using `validateAllJurisdictions` and `validateJurisdictionBudget`.

```bash
npx tsx scripts/ingest/audit.ts [--strict] [--json] [--target <path>] [--fail-on-warn] [--verbose] [--no-color]
```

- `--strict`: enforces strict tolerances (`<= 0.25%` warn, `<= 0.5%` error) and requires JSON numeric totals.
- `--json`: prints machine-readable JSON with per-jurisdiction totals, drift percentages, and checks.
- `--target <path>`: audits a specific jurisdiction folder (e.g. `data/provincial/ontario/2025`) or subtree (e.g. `data/provincial/ontario`); repeatable.
- Exits non-zero when any hard error occurs (including strict-mode failures) or when `--fail-on-warn` is set with warnings.

### 2. `scripts/ingest/build-jurisdiction.ts`

Converts a canonical manifest into `summary.json`, `sankey.json`, and provenance `README.md`.

```bash
npx tsx scripts/ingest/build-jurisdiction.ts --input <canonical.json> --out <data/...> [--check-only] [--json] [--timestamp <iso>]
```

- Converts `"dollars"`, `"thousands"`, `"millions"`, or `"billions"` accurately to CAD billions (rounded to 9 decimal places / nearest $1 to avoid floating-point noise).
- Runs `validateJurisdictionBudget(..., { strict: true })` and refuses to write any files if reconciliation drift exceeds `0.5%` or any accounting check fails.
- `--check-only`: runs full conversion and strict reconciliation without writing files.

### 3. `scripts/ingest/extract-pdf-tables.py`

Zero-dependency Python 3 helper wrapping `/usr/bin/pdftotext -layout` (supports English and French Public Accounts).

```bash
python3 scripts/ingest/extract-pdf-tables.py <public-accounts.pdf> \
  [--format markdown|json] \
  [--category all|operations|revenue|expense|debt] \
  [--pages 10-25,40] \
  [--top 20] \
  [--min-score 3] \
  [--include-raw] \
  [-o output.md]
```

- `--text`: reads pre-extracted layout text instead of running `pdftotext`.

---

## Accounting Invariants Enforced

| Check Code | Default Tolerance | Strict Tolerance | Description |
| --- | --- | --- | --- |
| `metadata_required` | Required | Required | Non-empty `name` and `financialYear` in `summary.json` |
| `source_url_valid` | `http(s)://` | `http(s)://` | Official primary source URL present |
| `totals_positive` | `> 0` | `> 0` | Finite positive `sankey.spending` and `sankey.revenue` (CAD billions) |
| `spending_tree_reconciles` | `<= 0.5%` pass / `<= 2.0%` warn | `<= 0.25%` pass / `<= 0.5%` warn | `sum(spending_data leaves)` matches `sankey.spending` |
| `revenue_tree_reconciles` | `<= 0.5%` pass / `<= 2.0%` warn | `<= 0.25%` pass / `<= 0.5%` warn | `sum(revenue_data leaves)` matches `sankey.revenue` |
| `summary_matches_sankey_spending` | `<= 0.5%` pass / `<= 2.0%` warn | `<= 0.25%` pass / `<= 0.5%` warn | `summary.totalProvincialSpending` matches `sankey.spending` |
| `ministries_sum_reconciles` | `<= 0.5%` pass / `<= 2.0%` warn | `<= 0.25%` pass / `<= 0.5%` warn | `sum(summary.ministries)` matches `summary.totalProvincialSpending` |
| `sankey_total_consistent` | `<= 1.0%` (warn) | `<= 1.0%` (warn) | `sankey.total` matches `max(spending, revenue)` or `spending` |
| `leaf_nodes_valid` | Zero bad leaves | Zero bad leaves | Every leaf has a label and finite numeric `amount` |
| `typed_numeric_totals` | Warn if string | Error if string | `summary.totalProvincialSpending` stored as a JSON number |
