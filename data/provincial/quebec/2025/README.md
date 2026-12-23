# Quebec Public Accounts — FY 2024-25 (`2025`)

## Official Primary Source

- **Document:** *Public Accounts 2024-2025 — Volume 1: Consolidated Financial Statements of the Gouvernement du Québec* (Fiscal year ended March 31, 2025)
- **Publisher:** Ministère des Finances du Québec
- **Publication / Audit Dates:** Legal deposit September 2025; Independent Auditor's Report by the Auditor General of Québec dated September 26, 2025; Minister of Finance transmittal letter dated October 2025.
- **Direct Official PDF:** https://cdn-contenu.quebec.ca/cdn-contenu/adm/min/finances/publications-adm/Comptes-publics/EN/CPTEN_vol1-2024-2025.pdf
- **Official Portal:** https://www.quebec.ca/en/government/public-finances/budget-public-accounts/public-accounts
- **Population Reference:** 9,056,044 (Statistics Canada Table 17-10-0009-01, 2024 estimate)

## Key Audited Figures (CAD Billions)

| Metric | Source Table / Page | Audited Amount ($M) | JSON Value ($B) |
| --- | --- | ---: | ---: |
| Total Revenue | Consolidated Statement of Operations (p. 79) | $156,088M | `156.088` |
| Own-Source Revenue | Consolidated Statement of Operations (p. 79) & Note 4 (pp. 91–92) | $125,590M | `125.590` |
| Federal Government Transfers | Consolidated Statement of Operations (p. 79) & Note 4 (p. 92) | $30,498M | `30.498` |
| Total Expenditure | Consolidated Statement of Operations (p. 79) & Appendix 2 (p. 179) | $161,263M | `161.263` |
| Portfolio Expenditure (25 portfolios) | Consolidated Statement of Operations (p. 79) & Appendix 2 (p. 179) | $151,294M | `151.294` |
| Debt Service (`debtInterest`) | Consolidated Statement of Operations (p. 79) & Note 5 (p. 96) | $9,969M | `9.969` |
| Annual Operating Deficit (`budgetBalance`) | Consolidated Statement of Operations (p. 79) | -$5,175M | `-5.175` |
| Net Debt (`netDebt`) | Consolidated Statement of Financial Position (p. 80) | $236,163M | `236.163` |
| Total Debts (`totalDebt`) | Consolidated Statement of Financial Position (p. 80) | $296,885M | `296.885` |

### Debt & Debt Service Notes
- **Total Debts vs. Gross Debt:** On the audited Consolidated Statement of Financial Position (p. 80), `Debts` stand at **$296,885M ($296.885B)**. In Section A.6 (*Additional Information*, p. 60), Québec also reports statutory *Gross debt* at **$255,999M ($256.0B)** (and *Gross debt including advance borrowings* at **$268,751M**), which deducts the Generations Fund ($16,855M) and sinking funds ($29,731M). `summary.json` records audited Statement of Financial Position `Debts` (`296.885`) and `Net Debt` (`236.163`).
- **Debt Service vs. Gross Interest on Debts:** Consolidated *Debt service* on the Statement of Operations (p. 79) is **$9,969M ($9.969B)**, comprising net debt service on debts of $9,836M (gross interest on debts of $11,575M plus derivative/sinking-fund expenses less $5,846M of sinking-fund, derivative, and investment revenues) plus $133M net interest on employee future benefits (Note 5, p. 96).

## Accounting Reconciliation

- **Spending tree leaves sum:** `$161.263000B` vs. `sankey.spending` `$161.263000B` — **0.000% drift**
- **Revenue tree leaves sum:** `$156.088000B` vs. `sankey.revenue` `$156.088000B` — **0.000% drift**
- **Summary ministries sum (25 portfolios + Debt Service = 26 entries):** `$161.263000B` vs. `summary.totalProvincialSpending` `$161.263000B` — **0.000% drift**
- **Cross-check vs. BuildCanada/CanadaSpends PR #243:** All 25 portfolio totals, all revenue line items, Debt Service ($9.969B), Net Debt ($236.163B), and Debts ($296.885B) match Volume 1 identically. Unlike PR #243 (which placed FY 2024-25 in `2024/`, omitted National Assembly, Persons Designated by the National Assembly, and Debt Service from `summary.ministries`, and relied on unaudited Volume 2 CSV adjustments), this dataset uses the `2025/` convention, relies 100% on audited Volume 1 tables (including Appendix 2 object breakdowns per portfolio), and reconciles cleanly to `$161.263B` with zero adjustment lines.
