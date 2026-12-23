# Saskatchewan Public Accounts — FY 2024-25 (`2025`)

## Official Primary Source

- **Document:** *2024-25 Public Accounts of Saskatchewan — Volume 1: Summary Financial Statements* (Fiscal year ended March 31, 2025)
- **Publisher:** Government of Saskatchewan, Ministry of Finance
- **Publication / Audit Dates:** Independent Auditor's Report by the Provincial Auditor of Saskatchewan dated June 24, 2025; Letters of Transmittal dated June 2025 (tabled in the Legislative Assembly June 30, 2025).
- **Direct Official PDF:** https://publications.saskatchewan.ca/api/v1/products/126507/formats/148484/download
- **Official Portal:** https://publications.saskatchewan.ca/#/categories/893
- **Population Reference:** 1,239,865 (Statistics Canada Table 17-10-0009-01, 2024 estimate)

## Key Audited Figures (CAD Billions)

| Metric | Source Table / Page | Audited Amount ($ thousands) | JSON Value ($B) |
| --- | --- | ---: | ---: |
| Total Revenue | Statement of Operations (p. 48) & Schedule 14 (p. 82) | $20,855,985 | `20.855985` |
| Total Own-Source Revenue | Schedule 14 (p. 82) | $17,063,692 | `17.063692` |
| Transfers from the Federal Government | Schedule 14 (p. 82) | $3,792,293 | `3.792293` |
| Total Expense | Statement of Operations (p. 48) & Schedule 15 (p. 83) | $21,104,849 | `21.104849` |
| Operating Deficit (`budgetBalance`) | Statement of Operations (p. 48) | -$248,864 | `-0.248864` |
| Financing Charges (`debtInterest`) | Statement of Operations (p. 48) & Schedule 16 (p. 83) | $950,540 | `0.95054` |
| Net Debt (`netDebt`) | Statement of Financial Position (p. 47) | $15,627,471 | `15.627471` |
| Public Debt (`totalDebt`) | Schedule 9 — Public Debt (p. 76) | $35,221,924 | `35.221924` |

### Debt & Crown Corporation Notes
- **Public Debt vs. General Debt:** On the Statement of Financial Position (p. 47), *General debt* is **$22,524,849 thousand ($22.525B)**. Schedule 9 (p. 76) reports total **Public Debt** of **$35,221,924 thousand ($35.222B)**, comprising General Debt ($22.525B) plus Government Business Enterprise (GBE)-specific debt ($12.697B, mainly SaskPower, SaskEnergy, and SaskTel). `summary.json` records `totalDebt: 35.221924` and `netDebt: 15.627471`.
- **Net Income from Government Business Enterprises ($784,591 thousand, Schedule 3, pp. 68–69):** Comprises Liquor and Gaming Authority (+$272.2M), Lotteries and Gaming Saskatchewan (+$224.5M), Workers' Compensation Board (+$190.7M), SaskEnergy (+$90.5M), SaskTel (+$82.2M), SaskPower (+$75.7M), Saskatchewan Government Insurance (+$43.2M), SaskWater (+$8.6M), Municipal Financing Corp. (+$0.7M), Saskatchewan Auto Fund (-$198.0M), and consolidation adjustments (-$5.8M). Kept as a single consolidated revenue leaf (`0.784591`) in `sankey.json` to match Schedule 14 and avoid negative-child distortion.

## Accounting Reconciliation

- **Spending tree leaves sum:** `$21.104849B` vs. `sankey.spending` `$21.104849B` — **0.000% drift**
- **Revenue tree leaves sum:** `$20.855985B` vs. `sankey.revenue` `$20.855985B` — **0.000% drift**
- **Summary ministries/themes sum (11 themes):** `$21.104849B` vs. `summary.totalProvincialSpending` `$21.104849B` — **0.000% drift**
