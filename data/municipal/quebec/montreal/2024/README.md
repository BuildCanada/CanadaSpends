# Montreal Municipal Data — 2024 Audited Consolidated Financial Statements

## Official Sources

- **Primary Document:** [Ville de Montréal — Annual Financial Report 2024 (English version)](https://mtl.ged.montreal.ca/constellio/?collection=mtlca&portal=REPDOCVDM#!displayDocument/00000120414), Fiscal Year Ended December 31, 2024
- **Official Portal:** [Ville de Montréal — Bilan financier 2024](https://montreal.ca/articles/bilan-financier-2024-de-montreal-91858)
- **Independent Auditors:** Andrée Cossette, CPA auditor (Auditor General of Ville de Montréal) and Deloitte LLP (Independent Auditors' Report, pp. 2–4, dated June 13, 2025; qualified opinion solely regarding PS 3160 public-private partnership completeness)
- **Population Source:** [Institut de la statistique du Québec — Total population of municipalities of 25,000 and over](https://statistique.quebec.ca/en/produit/tableau/total-population-of-municipalities-of-25000-and-over) — **1,910,484** (July 1, 2024 estimate for Ville de Montréal)

## Source Pages Used

| Statement / Schedule | Report Page | PDF Page |
| --- | --- | --- |
| Independent Auditors' Report | pp. 2–4 | pp. 20–22 |
| Consolidated Statement of Financial Position | p. 5 | p. 23 |
| Consolidated Statement of Operations and Accumulated Operating Surplus | p. 6 | p. 24 |
| Schedule 2 — Consolidated Operations Itemized by Organization | p. 11 | p. 29 |
| Schedule 5 — Consolidated Expenditures by Item and by Organization | p. 14 | p. 32 |
| Note 19 (Transfer Revenues) & Note 20 (Interest Income) | p. 55 | p. 73 |
| Table 4 — Consolidated Net Total Long-Term Debt | p. 74 | p. 92 |

## Exact Accounting Reconciliation (in $ thousands CAD)

### Revenues (Report p. 6, Schedule 2 p. 11, Notes 19–20 p. 55)

| Line Item | Audited 2024 ($000s) | CAD Billions |
| --- | ---: | ---: |
| Property taxes (`Taxes`) | $4,174,298 | 4.174298 |
| Services rendered | $2,155,564 | 2.155564 |
| Transfers — Operating (Québec $742,452 + CMM $68,275 + Canada $31,965) | $842,692 | 0.842692 |
| Transfers — Capital & investing (Québec net $557,407 + Canada $109,100 + Other $4,361 + CMM $753) | $671,621 | 0.671621 |
| Quota shares (agglomeration) | $544,237 | 0.544237 |
| Fee collection | $416,493 | 0.416493 |
| Payments in lieu of taxes | $287,923 | 0.287923 |
| Fines and penalties | $214,107 | 0.214107 |
| Other revenues (Operating $119,307 + Capital $35,135 + Developers' contributions $4,776) | $159,218 | 0.159218 |
| Portfolio investment income (Sinking fund $91,844 + Unrestricted $26,677) | $118,521 | 0.118521 |
| Other interest income (Cash & other $58,518 + Tax arrears $32,678) | $91,196 | 0.091196 |
| **Total Consolidated Revenues** | **$9,675,870** | **9.675870** |

### Expenditures (Report p. 6)

| Functional Category | Audited 2024 ($000s) | CAD Billions | Share |
| --- | ---: | ---: | ---: |
| Transportation | $3,612,593 | 3.612593 | 41.5% |
| Public security | $1,364,228 | 1.364228 | 15.7% |
| Recreation and culture | $1,006,407 | 1.006407 | 11.5% |
| General administration | $810,408 | 0.810408 | 9.3% |
| Environmental hygiene | $684,792 | 0.684792 | 7.9% |
| Financing expenses | $572,070 | 0.572070 | 6.6% |
| Health and welfare | $333,470 | 0.333470 | 3.8% |
| Urban planning and development | $330,257 | 0.330257 | 3.8% |
| **Total Consolidated Expenditures** | **$8,714,225** | **8.714225** | **100.0%** |

### Reconciliation Summary

- **Total Revenue:** `$9,675,870K` (`9.675870B`) — leaf sum exact (`0.000%` drift)
- **Total Spending:** `$8,714,225K` (`8.714225B`) — leaf sum and ministries sum exact (`0.000%` drift)
- **Operating Surplus for the Year:** `$9,675,870K - $8,714,225K = $961,645K` (`0.961645B`)
- **Net Debt (p. 5):** `$10,977,415K` (`10.977415B`)
- **Long-Term Debt (p. 5):** `$14,580,659K` (`14.580659B`; excluding `$2,045,263K` temporary loans)
- **Debt Interest (Schedule 5, p. 14):** `$518,080K` (`0.518080B` = `$395,631K` borne by municipality + `$99,696K` borne by Québec + `$22,753K` borne by third parties; total Financing expenses including `$53,992K` other financing expenses is `$572,070K`)
- **Total Employees:** `null` (not reported as an audited consolidated figure in the 2024 Annual Financial Report)
- **Cross-check vs. PR #219:** Upstream PR #219 matched the headline Statement of Operations revenue/spending figures but left `summary.totalProvincialSpending = 0`, omitted `Financing expenses` from `ministries`, set `sankey.total` to the surplus (`0.962`) instead of `max(revenue, spending)`, and used negative `Eliminations` leaves. All figures here are re-verified directly against Ville de Montréal's official 2024 report with zero drift.
