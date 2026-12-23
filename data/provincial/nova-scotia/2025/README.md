# Nova Scotia Public Accounts — FY 2024-25 (`2025`)

## Official Primary Source

- **Document:** *Province of Nova Scotia Public Accounts — Volume 1: Consolidated Financial Statements for the Fiscal Year Ended March 31, 2025*
- **Publisher:** Province of Nova Scotia, Department of Finance and Treasury Board
- **Publication / Audit Dates:** Independent Auditor's Report by the Auditor General of Nova Scotia dated September 19, 2025 (unmodified opinion).
- **Direct Official PDF:** https://notices.novascotia.ca/files/public-accounts/2025/pa-volume-1-financial-statements-2025.pdf
- **Official Portal:** https://beta.novascotia.ca/public-accounts
- **Population Reference:** 1,076,374 (Statistics Canada Table 17-10-0009-01, 2024 estimate; matches Nova Scotia's reported unmatured debt per capita of $17,939 on p. 25: `$19,309.59M / 1,076,374 = $17,939`)

## Key Audited Figures (CAD Billions)

| Metric | Source Table / Page | Audited Amount ($ thousands) | JSON Value ($B) |
| --- | --- | ---: | ---: |
| Total Revenue | Statement 2 (p. 80) & Schedule 1 (p. 116) | $18,220,679 | `18.220679` |
| Provincial Sources Revenue | Statement 2 (p. 80) & Schedule 1 (p. 116) | $12,213,254 | `12.213254` |
| Federal Sources Revenue | Statement 2 (p. 80) & Schedule 1 (p. 116) | $6,007,425 | `6.007425` |
| Total Expenses | Statement 2 (p. 80) & Schedule 2 (pp. 117–120) | $17,955,891 | `17.955891` |
| Provincial Surplus (`budgetBalance`) | Statement 2 (p. 80) | +$264,788 | `0.264788` |
| Debt Servicing Costs (`debtInterest`) | Statement 2 (p. 80), Note 7 (p. 101) & Schedule 2 (p. 120) | $874,513 | `0.874513` |
| Net Debt (`netDebt`) | Statement 1 (p. 79) | $20,843,600 | `20.8436` |
| Gross Unmatured Debt (`totalDebt`) | Schedule 4 (p. 123) | $19,330,521 | `19.330521` |

### Debt & Accounting Notes
- **Net Debt vs. Unmatured Debt:** On Statement 1 (p. 79), Total Liabilities are **$28,143,152 thousand ($28.143B)** (including Unmatured Debt of $19.310B net of $20.9M repurchased own debt, Pension/Retirement Obligations of $3.008B, Accounts Payable of $2.920B, Bank Advances & Short-Term Borrowings of $1.062B, and Environmental/ARO liabilities of $1.214B) less Financial Assets of **$7,299,552 thousand ($7.300B)**, yielding **Net Debt of $20,843,600 thousand ($20.844B)**. Schedule 4 (p. 123) reports **Gross Unmatured Debt of $19,330,521 thousand ($19.331B)** and Net Unmatured Debt of $19,309,590 thousand ($19.310B).
- **Pension Valuation Adjustment (-$16,151 thousand):** Reported as an expense recovery on Statement 2 (p. 80) and Schedule 2 (p. 119), included faithfully so departmental spending reconciles to Total Expenses (`$17,955,891` thousand) with zero drift.

## Accounting Reconciliation

- **Spending tree leaves sum:** `$17.955891B` vs. `sankey.spending` `$17.955891B` — **0.000% drift**
- **Revenue tree leaves sum:** `$18.220679B` vs. `sankey.revenue` `$18.220679B` — **0.000% drift**
- **Summary ministries sum (26 departments/lines):** `$17.955891B` vs. `summary.totalProvincialSpending` `$17.955891B` — **0.000% drift**
