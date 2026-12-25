# Vancouver Municipal Data — 2024 Annual Financial Report

## Data Source

**Primary document:** [City of Vancouver 2024 Annual Financial Report](https://vancouver.ca/files/cov/2024-annual-financial-report.pdf) (`data_cleaning/raw_data/2024-annual-financial-report.pdf`) for the fiscal year ended December 31, 2024.

## Audited Reconciliation

All figures below are in thousands of dollars (`$000s`) as published in the audited Consolidated Financial Statements, and converted to **billions of dollars** (`÷ 1,000,000`) in `sankey.json` and `summary.json`:

| Line Item                                                                             | Audited ($000s) |    JSON ($B) | Source Reference                                 |
| ------------------------------------------------------------------------------------- | --------------: | -----------: | ------------------------------------------------ |
| Consolidated Statement of Operations — Revenues (net)                                 |      $3,164,278 |     3.164278 | Report p. 15 (PDF p. 18)                         |
| Taxes collected on behalf of other taxing authorities                                 |        $965,907 |     0.965907 | Note 15(g), Report p. 35 (PDF p. 38)             |
| **Total Gross Revenue (`sankey.revenue`)**                                            |  **$4,130,185** | **4.130185** | Note 15(g) + Note 19 (p. 39) + Note 20 (p. 41)   |
| Consolidated Statement of Operations — Operating Expenses (9 segments)                |      $2,303,644 |     2.303644 | Report p. 15 / Note 20, Report p. 41 (PDF p. 44) |
| Taxes remitted to Provincial & Regional Taxing Authorities                            |        $965,907 |     0.965907 | Note 15(g), Report p. 35 (PDF p. 38)             |
| Net Tangible Capital Asset additions (additions $651,775 less disposals $9,723)       |        $642,052 |     0.642052 | Report p. 16 / Note 13, Report p. 30 (PDF p. 33) |
| Change in inventory and prepaids (outflow)                                            |          $1,586 |     0.001586 | Report p. 16 (PDF p. 19)                         |
| **Total Spending & Outflows (`sankey.spending` / `summary.totalProvincialSpending`)** |  **$3,913,189** | **3.913189** | Sum of all 12 categories (0.00% drift)           |
| **Change in Net Financial Assets (`revenue − spending`)**                             |    **$216,996** | **0.216996** | Report p. 16 (PDF p. 19)                         |

## Notes

- **Annual Surplus vs. Change in Net Financial Assets:** On the Consolidated Statement of Operations (p. 15), the accrual annual surplus is `$860,634` thousand (`$3,164,278 − $2,303,644`). Because this visualization includes net tangible capital asset additions (`$642,052` thousand, Note 13) and the increase in inventory and prepaids (`$1,586` thousand, p. 16), the resulting net balance (`$4,130,185 − $3,913,189 = $216,996` thousand) matches the audited **Change in net financial assets** on Report p. 16 to the exact thousand dollars.
- **Units:** Every leaf in `sankey.json` and every category in `summary.json` is stored in **billions of dollars** with exact 6-decimal precision (`$000s ÷ 1,000,000`).
