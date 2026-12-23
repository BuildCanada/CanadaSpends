"use client";

import { useState, useMemo, useEffect, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { useLingui, Trans } from "@lingui/react/macro";

import { CombinedSpendingChart } from "@/components/CombinedSpendingChart";
import { JurisdictionComparisonChart } from "@/components/JurisdictionComparisonChart";
import { H1, H2, PageContent, Section } from "@/components/Layout";
import { StatCard } from "@/components/StatCard";
import { calculatePersonalTaxBreakdown } from "@/lib/personalTaxBreakdown";
import { formatCurrency, formatWholeDollars } from "@/lib/format";
import {
  calculateDetailedTax,
  type CreditLine,
  type TaxReductionLine,
  type DetailedTaxCalculation,
  CODE_TO_PROVINCE,
  getBracketTaxBreakdown,
  getDefaultYear,
  getSupportedYears,
  getTaxConfig,
  PROVINCE_NAMES,
  PROVINCE_TO_CODE,
  SupportedYear,
  type TaxBracket,
  TaxYearProvinceConfig,
} from "@/lib/tax";
import { localizedPath } from "@/lib/utils";

// Provinces sorted alphabetically for dropdown
const PROVINCES_SORTED = Object.entries(PROVINCE_NAMES).sort((a, b) =>
  a[1].localeCompare(b[1]),
);

interface TaxCalculatorFormProps {
  income: number;
  setIncome: (income: number) => void;
  province: string;
  setProvince: (province: string) => void;
  year: SupportedYear;
  setYear: (year: SupportedYear) => void;
}

function TaxCalculatorForm({
  income,
  setIncome,
  province,
  setProvince,
  year,
  setYear,
}: TaxCalculatorFormProps) {
  const { t } = useLingui();
  const supportedYears = getSupportedYears();

  return (
    <div className="bg-card p-6 rounded-lg shadow-sm border">
      <H2>{t`Calculate Your Tax Contribution`}</H2>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mt-6">
        <div>
          <label
            htmlFor="income"
            className="block text-sm font-medium text-gray-700 mb-2"
          >
            {t`Annual Income (CAD)`}
          </label>
          <input
            type="text"
            id="income"
            value={income ? income.toLocaleString() : ""}
            onChange={(e) => {
              const value = e.target.value.replace(/,/g, "");
              const numericValue = Number(value);
              if (!isNaN(numericValue) || value === "") {
                setIncome(numericValue);
              }
            }}
            placeholder={t`100,000`}
            className="w-full bg-input/50 px-3 py-2 border border-border rounded-md focus:outline-none focus:ring-2 focus:ring-ring"
          />
        </div>

        <div>
          <label
            htmlFor="province"
            className="block text-sm font-medium text-muted-foreground mb-2"
          >
            {t`Province/Territory`}
          </label>
          <select
            id="province"
            value={province}
            onChange={(e) => setProvince(e.target.value)}
            className="w-full px-3 py-2 border border-border bg-input/50 rounded-md focus:outline-none focus:ring-2 focus:ring-ring"
          >
            {PROVINCES_SORTED.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="year"
            className="block text-sm font-medium text-muted-foreground mb-2"
          >
            {t`Tax Year`}
          </label>
          <select
            id="year"
            value={year}
            onChange={(e) => setYear(e.target.value as SupportedYear)}
            className="w-full px-3 py-2 border border-border bg-input/50 rounded-md focus:outline-none focus:ring-2 focus:ring-ring"
          >
            {supportedYears.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>
      </div>
    </div>
  );
}

interface TaxSummaryProps {
  taxCalculation: ReturnType<typeof calculateDetailedTax>;
}

function TaxSummary({ taxCalculation }: TaxSummaryProps) {
  const { t } = useLingui();

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
      <StatCard
        title={t`Federal Tax`}
        value={formatCurrency(taxCalculation.federalTax)}
        subtitle={t`Estimated income tax paid to federal government`}
      />
      <StatCard
        title={t`Provincial Tax`}
        value={formatCurrency(taxCalculation.provincialTax)}
        subtitle={t`Estimated income tax paid to provincial government`}
      />
      <StatCard
        title={t`Total Tax`}
        value={formatCurrency(taxCalculation.totalTax)}
        subtitle={t`Estimated combined tax`}
      />
      <StatCard
        title={t`Effective Rate`}
        value={`${taxCalculation.effectiveTaxRate.toFixed(1)}%`}
        subtitle={t`Effective tax rate`}
      />
    </div>
  );
}

// Helper to format percentage
function formatPercent(rate: number): string {
  return `${(rate * 100).toFixed((rate * 100) % 1 === 0 ? 0 : 2)}%`;
}

// Income tax brackets section: tax by bracket on taxable income, less the
// non-refundable credits the calculator applied
// Credit and reduction names come from the calculator in English; label
// them by their stable ids so every language gets a translated name.
function useTaxLabels() {
  const { t } = useLingui();
  const credits: Record<CreditLine["id"], string> = {
    basicPersonalAmount: t`Basic personal amount credit`,
    payrollContributions: t`CPP/QPP and EI contributions credit`,
    employmentAmount: t`Canada employment amount credit`,
  };
  const lowIncome = t`Low-income tax reduction`;
  const reductions: Record<string, string> = {
    "bc-tax-reduction": t`BC tax reduction credit`,
    "ontario-tax-reduction": t`Ontario Tax Reduction`,
    "ontario-lift": t`Low-income Individuals and Families Tax (LIFT) credit`,
    "nb-low-income": lowIncome,
    "ns-low-income": lowIncome,
    "pe-low-income": lowIncome,
    "nl-low-income": lowIncome,
  };
  return {
    credit: (credit: CreditLine) => credits[credit.id] ?? credit.name,
    reduction: (reduction: TaxReductionLine) =>
      reductions[reduction.id] ?? reduction.name,
    workersDeduction: t`Deduction for workers`,
  };
}

function IncomeTaxBracketsSection({
  title,
  brackets,
  taxableIncome,
  credits,
  tax,
}: {
  title: string;
  brackets: TaxBracket[];
  taxableIncome: number;
  credits: CreditLine[];
  tax: number;
}) {
  const labels = useTaxLabels();
  const breakdown = getBracketTaxBreakdown(taxableIncome, brackets);
  const creditRate = brackets[0]?.rate ?? 0;

  return (
    <div>
      <h4 className="font-semibold text-base mb-3">{title}</h4>
      <table className="w-full text-left">
        <thead>
          <tr>
            <th className="pb-2 font-medium text-sm text-muted-foreground">
              <Trans>Tax bracket</Trans>
            </th>
            <th className="pb-2 font-medium text-sm text-muted-foreground text-right w-20">
              <Trans>Rate</Trans>
            </th>
            <th className="pb-2 font-medium text-sm text-muted-foreground text-right w-20">
              <Trans>Tax</Trans>
            </th>
          </tr>
        </thead>
        <tbody className="text-card-foreground/80 text-sm">
          {breakdown.map((item, index) => (
            <tr
              key={index}
              className={item.taxAmount === 0 ? "opacity-40" : ""}
            >
              <td className="py-1">
                {item.bracket.max === null
                  ? `More than ${formatWholeDollars(item.bracket.min)}`
                  : index === 0
                    ? `First ${formatWholeDollars(item.bracket.max)}`
                    : `${formatWholeDollars(item.bracket.min)} - ${formatWholeDollars(item.bracket.max)}`}
              </td>
              <td className="py-1 text-right">
                {formatPercent(item.bracket.rate)}
              </td>
              <td className="py-1 text-right font-medium">
                {formatWholeDollars(item.taxAmount)}
              </td>
            </tr>
          ))}
          {credits.map((credit, index) => (
            <tr
              key={credit.id}
              className={index === 0 ? "border-t border-border" : ""}
            >
              <td className="py-1 text-muted-foreground text-xs" colSpan={2}>
                <Trans>
                  {labels.credit(credit)} ({formatWholeDollars(credit.amount)} ×{" "}
                  {formatPercent(creditRate)})
                </Trans>
              </td>
              <td className="py-1 text-right font-medium text-red-600">
                -{formatWholeDollars(credit.value)}
              </td>
            </tr>
          ))}
          <tr className="font-semibold">
            <td className="py-1" colSpan={2}>
              <Trans>Total</Trans>
            </td>
            <td className="py-1 text-right">{formatWholeDollars(tax)}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

interface DeductionItem {
  label: string;
  sublabel?: string;
  amount: number;
}

interface TaxableIncomeBreakdown {
  grossIncome: number;
  taxableIncome: number;
  deductionTotal: number;
  deductionItems: DeductionItem[];
}

// The line 22215 CPP/QPP enhanced-contribution deduction, from the
// calculator. It reduces taxable income for both federal and provincial
// brackets, so it's shown on both cards.
function getTaxableIncomeBreakdown(
  calculation: DetailedTaxCalculation,
  config: TaxYearProvinceConfig,
): TaxableIncomeBreakdown {
  const pensionConfig =
    config.provincial.pensionPlanOverride ?? config.federal.cpp;
  const pensionAdditionalConfig =
    config.provincial.pensionPlanAdditionalOverride ?? config.federal.cpp2;
  const enhancedPortion = calculation.cppQppEnhancedPortion;
  const pensionAdditionalAmount = calculation.cpp2Contribution;

  const deductionItems: DeductionItem[] = [];
  if (enhancedPortion > 0 && pensionConfig.baseRate !== undefined) {
    deductionItems.push({
      label: `${pensionConfig.shortName} enhanced portion (line 22215)`,
      sublabel: `${formatPercent(pensionConfig.rate - pensionConfig.baseRate)} of pensionable earnings`,
      amount: enhancedPortion,
    });
  }
  if (pensionAdditionalAmount > 0) {
    deductionItems.push({
      label: `${pensionAdditionalConfig.shortName} (line 22215, fully deductible)`,
      amount: pensionAdditionalAmount,
    });
  }

  return {
    grossIncome: calculation.grossIncome,
    taxableIncome: calculation.taxableIncome,
    deductionTotal: calculation.cppQppEnhancedDeduction,
    deductionItems,
  };
}

// Taxable income section: shows gross income reduced by the line 22215
// CPP/QPP enhanced contribution deduction. The deduction detail is hidden
// behind an expandable `<details>` so it doesn't read as a reduction in
// total tax owing.
function TaxableIncomeSection({
  breakdown,
}: {
  breakdown: TaxableIncomeBreakdown;
}) {
  const {
    grossIncome: income,
    taxableIncome,
    deductionItems,
    deductionTotal,
  } = breakdown;
  const hasDeduction = deductionTotal > 0;

  return (
    <div className="mb-6">
      <div className="flex justify-between items-baseline">
        <h4 className="font-semibold text-base">
          <Trans>Total Taxable Income</Trans>
        </h4>
        <span className="font-semibold text-base">
          {formatWholeDollars(taxableIncome)}
        </span>
      </div>
      {hasDeduction && (
        <details className="mt-2 group">
          <summary className="cursor-pointer text-xs text-muted-foreground hover:text-foreground select-none">
            <Trans>
              {formatWholeDollars(income)} gross income less{" "}
              {formatWholeDollars(deductionTotal)} CPP/QPP enhanced deduction
              (line 22215)
            </Trans>
          </summary>
          <table className="w-full text-left text-sm mt-2">
            <tbody>
              <tr>
                <td className="py-1 text-muted-foreground">
                  <Trans>Gross employment income</Trans>
                </td>
                <td className="py-1 text-right font-medium w-24">
                  {formatWholeDollars(income)}
                </td>
              </tr>
              {deductionItems.map((item, index) => (
                <tr key={index}>
                  <td className="py-1 text-muted-foreground">
                    <div>{item.label}</div>
                    {item.sublabel && (
                      <div className="text-xs text-muted-foreground/70">
                        {item.sublabel}
                      </div>
                    )}
                  </td>
                  <td className="py-1 text-right font-medium align-top w-24 text-red-600">
                    -{formatWholeDollars(item.amount)}
                  </td>
                </tr>
              ))}
              <tr className="font-semibold border-t border-border">
                <td className="py-1">
                  <Trans>Taxable income</Trans>
                </td>
                <td className="py-1 text-right w-24">
                  {formatWholeDollars(taxableIncome)}
                </td>
              </tr>
            </tbody>
          </table>
        </details>
      )}
    </div>
  );
}

// Federal Tax Card - all federal taxes in one card
interface FederalTaxCardProps {
  config: TaxYearProvinceConfig["federal"];
  provincialConfig: TaxYearProvinceConfig["provincial"];
  taxableBreakdown: TaxableIncomeBreakdown;
  calculation: DetailedTaxCalculation;
}

function FederalTaxCard({
  config,
  provincialConfig,
  taxableBreakdown,
  calculation,
}: FederalTaxCardProps) {
  // Every amount comes from the calculator; the card only displays it.
  // CPP/CPP2 are federal unless the province runs its own plan (Quebec QPP,
  // shown on the provincial card).
  const eiConfig = provincialConfig.eiOverride ?? config.ei;
  const hasProvincialPension = !!provincialConfig.pensionPlanOverride;
  const cppAmount = hasProvincialPension ? 0 : calculation.cppContribution;
  const cpp2Amount = hasProvincialPension ? 0 : calculation.cpp2Contribution;
  const eiAmount = calculation.eiContribution;
  const payrollTotal = cppAmount + cpp2Amount + eiAmount;

  // Federal income tax comes from the calculator: brackets on taxable income
  // (after the line 22215 deduction), less non-refundable credits.
  const { taxableIncome } = taxableBreakdown;
  const incomeTaxAmount = calculation.federalIncomeTax;

  const federalAbatementConfig = provincialConfig.federalAbatement;
  const federalAbatementAmount = calculation.federalAbatement;

  const totalFederalTax = calculation.federalTax;

  return (
    <div className="bg-card rounded-lg shadow-sm border p-6 flex flex-col">
      <div className="flex-grow">
        <h3 className="font-bold text-lg mb-4">
          <Trans>Federal Taxes</Trans>
        </h3>

        {/* Taxable Income (with line 22215 deduction details collapsed) */}
        <TaxableIncomeSection breakdown={taxableBreakdown} />

        {/* Income Tax Brackets (applied to taxable income) */}
        <IncomeTaxBracketsSection
          title={config.incomeTax.name}
          brackets={config.incomeTax.brackets}
          taxableIncome={taxableIncome}
          credits={calculation.federalCredits}
          tax={incomeTaxAmount}
        />

        {/* Federal Abatement (if applicable) */}
        {federalAbatementConfig && federalAbatementAmount > 0 && (
          <div className="mt-6 pt-4 border-t border-border">
            <h4 className="font-semibold text-base mb-2">
              {federalAbatementConfig.name}
            </h4>
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">
                <Trans>
                  {formatPercent(federalAbatementConfig.rate)} of federal income
                  tax
                </Trans>
              </span>
              <span className="font-medium text-red-600">
                -{formatWholeDollars(federalAbatementAmount)}
              </span>
            </div>
          </div>
        )}

        {/* Payroll Contributions */}
        <div className="mt-6 pt-4 border-t border-border">
          <h4 className="font-semibold text-base mb-3">
            <Trans>Payroll Contributions</Trans>
          </h4>
          <table className="w-full text-left text-sm">
            <tbody>
              {!hasProvincialPension && (
                <>
                  <tr>
                    <td className="py-1 text-muted-foreground">
                      <div>{config.cpp.shortName}</div>
                      <div className="text-xs text-muted-foreground/70">
                        {formatWholeDollars(config.cpp.exemption)} -{" "}
                        {formatWholeDollars(config.cpp.maxEarnings)}
                      </div>
                    </td>
                    <td className="py-1 text-right align-top w-20">
                      {formatPercent(config.cpp.rate)}
                    </td>
                    <td className="py-1 text-right font-medium align-top w-20">
                      {formatWholeDollars(cppAmount)}
                    </td>
                  </tr>
                  <tr className={cpp2Amount === 0 ? "opacity-40" : ""}>
                    <td className="py-1 text-muted-foreground">
                      <div>{config.cpp2.shortName}</div>
                      <div className="text-xs text-muted-foreground/70">
                        {formatWholeDollars(config.cpp2.ympe)} -{" "}
                        {formatWholeDollars(config.cpp2.yampe)}
                      </div>
                    </td>
                    <td className="py-1 text-right align-top w-20">
                      {formatPercent(config.cpp2.rate)}
                    </td>
                    <td className="py-1 text-right font-medium align-top w-20">
                      {formatWholeDollars(cpp2Amount)}
                    </td>
                  </tr>
                </>
              )}
              <tr>
                <td className="py-1 text-muted-foreground">
                  <div>{eiConfig.shortName}</div>
                  <div className="text-xs text-muted-foreground/70">
                    <Trans>First</Trans>{" "}
                    {formatWholeDollars(eiConfig.maxEarnings)}
                  </div>
                </td>
                <td className="py-1 text-right align-top w-20">
                  {formatPercent(eiConfig.rate)}
                </td>
                <td className="py-1 text-right font-medium align-top w-20">
                  {formatWholeDollars(eiAmount)}
                </td>
              </tr>
              <tr className="font-semibold border-t border-border">
                <td className="py-1" colSpan={2}>
                  <Trans>Total</Trans>
                </td>
                <td className="py-1 text-right w-20">
                  {formatWholeDollars(payrollTotal)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* Overall Total */}
      <div className="mt-6 pt-4 border-t-2 border-border">
        <div className="flex justify-between items-center text-lg font-bold">
          <span>
            <Trans>Total Federal Tax</Trans>
          </span>
          <span>{formatWholeDollars(totalFederalTax)}</span>
        </div>
      </div>
    </div>
  );
}

// Provincial Tax Card - all provincial taxes in one card
interface ProvincialTaxCardProps {
  provinceName: string;
  config: TaxYearProvinceConfig["provincial"];
  income: number;
  taxableBreakdown: TaxableIncomeBreakdown;
  calculation: DetailedTaxCalculation;
}

function ProvincialTaxCard({
  provinceName,
  config,
  income,
  taxableBreakdown,
  calculation,
}: ProvincialTaxCardProps) {
  const labels = useTaxLabels();
  // Every amount comes from the calculator; the card only displays it.
  const healthPremiumAmount = calculation.healthPremium;
  const parentalInsuranceAmount = calculation.parentalInsuranceContribution;
  const provincialPensionAmount = config.pensionPlanOverride
    ? calculation.cppContribution
    : 0;
  const provincialPensionAdditionalAmount = config.pensionPlanAdditionalOverride
    ? calculation.cpp2Contribution
    : 0;

  // Provincial income tax comes from the calculator: brackets on provincial
  // taxable income (after the line 22215 deduction and any provincial-only
  // deduction), less non-refundable credits.
  const taxableIncome = calculation.provincialTaxableIncome;
  const employmentDeduction = calculation.provincialEmploymentDeduction;
  const provincialTax = calculation.provincialIncomeTax;
  const surtaxAmount = calculation.surtax;
  const taxReductions = calculation.provincialTaxReductions;

  const totalProvincialTax = calculation.provincialTax;

  return (
    <div className="bg-card rounded-lg shadow-sm border p-6 flex flex-col">
      <div className="flex-grow">
        <h3 className="font-bold text-lg mb-4">
          <Trans>{provinceName} Taxes</Trans>
        </h3>

        {/* Taxable Income (with line 22215 deduction details collapsed) */}
        <TaxableIncomeSection breakdown={taxableBreakdown} />

        {/* Provincial-only deduction (e.g., Quebec deduction for workers) */}
        {employmentDeduction > 0 && config.employmentDeduction && (
          <div className="-mt-4 mb-6 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">
                {labels.workersDeduction}
              </span>
              <span className="font-medium text-red-600">
                -{formatWholeDollars(employmentDeduction)}
              </span>
            </div>
            <div className="flex justify-between font-semibold">
              <span>
                <Trans>{provinceName} taxable income</Trans>
              </span>
              <span>{formatWholeDollars(taxableIncome)}</span>
            </div>
          </div>
        )}

        {/* Income Tax Brackets (applied to taxable income) */}
        <IncomeTaxBracketsSection
          title={config.incomeTax.name}
          brackets={config.incomeTax.brackets}
          taxableIncome={taxableIncome}
          credits={calculation.provincialCredits}
          tax={provincialTax}
        />

        {/* Surtax (if applicable) */}
        {config.surtax && (
          <div className="mt-6 pt-4 border-t border-border">
            <h4 className="font-semibold text-base mb-2">
              {config.surtax.name}
            </h4>
            <p className="text-xs text-muted-foreground mb-2">
              <Trans>
                Applied to provincial tax of {formatWholeDollars(provincialTax)}
              </Trans>
            </p>
            <table className="w-full text-left text-sm">
              <tbody>
                {calculation.surtaxTiers.map((tier) => (
                  <tr
                    key={tier.threshold}
                    className={tier.amount === 0 ? "opacity-40" : ""}
                  >
                    <td className="py-1 text-muted-foreground">
                      <Trans>Above {formatWholeDollars(tier.threshold)}</Trans>
                    </td>
                    <td className="py-1 text-right w-20">
                      {formatPercent(tier.rate)}
                    </td>
                    <td className="py-1 text-right font-medium w-20">
                      {formatWholeDollars(tier.amount)}
                    </td>
                  </tr>
                ))}
                <tr className="font-semibold border-t border-border">
                  <td className="py-1" colSpan={2}>
                    <Trans>Total</Trans>
                  </td>
                  <td className="py-1 text-right w-20">
                    {formatWholeDollars(surtaxAmount)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        )}

        {/* Low-income tax reductions (e.g., BC tax reduction credit) */}
        {taxReductions.length > 0 && (
          <div className="mt-6 pt-4 border-t border-border">
            <h4 className="font-semibold text-base mb-2">
              <Trans>Low-income tax reductions</Trans>
            </h4>
            <table className="w-full text-left text-sm">
              <tbody>
                {taxReductions.map((reduction) => (
                  <tr key={reduction.id}>
                    <td className="py-1 text-muted-foreground">
                      {labels.reduction(reduction)}
                    </td>
                    <td className="py-1 text-right font-medium text-red-600 w-20">
                      -{formatWholeDollars(reduction.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Health Premium (if applicable) */}
        {config.healthPremium && (
          <div className="mt-6 pt-4 border-t border-border">
            <h4 className="font-semibold text-base mb-2">
              {config.healthPremium.name}
            </h4>
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">
                <Trans>Based on income of {formatWholeDollars(income)}</Trans>
              </span>
              <span className="font-medium">
                {formatWholeDollars(healthPremiumAmount)}
              </span>
            </div>
          </div>
        )}

        {/* Province-administered pension plan (e.g., Quebec QPP / QPP2) */}
        {config.pensionPlanOverride && (
          <div className="mt-6 pt-4 border-t border-border">
            <h4 className="font-semibold text-base mb-3">
              {config.pensionPlanOverride.name}
            </h4>
            <table className="w-full text-left text-sm">
              <tbody>
                <tr>
                  <td className="py-1 text-muted-foreground">
                    <div>{config.pensionPlanOverride.shortName}</div>
                    <div className="text-xs text-muted-foreground/70">
                      {formatWholeDollars(config.pensionPlanOverride.exemption)}{" "}
                      -{" "}
                      {formatWholeDollars(
                        config.pensionPlanOverride.maxEarnings,
                      )}
                    </div>
                  </td>
                  <td className="py-1 text-right align-top w-20">
                    {formatPercent(config.pensionPlanOverride.rate)}
                  </td>
                  <td className="py-1 text-right font-medium align-top w-20">
                    {formatWholeDollars(provincialPensionAmount)}
                  </td>
                </tr>
                {config.pensionPlanAdditionalOverride && (
                  <tr
                    className={
                      provincialPensionAdditionalAmount === 0
                        ? "opacity-40"
                        : ""
                    }
                  >
                    <td className="py-1 text-muted-foreground">
                      <div>
                        {config.pensionPlanAdditionalOverride.shortName}
                      </div>
                      <div className="text-xs text-muted-foreground/70">
                        {formatWholeDollars(
                          config.pensionPlanAdditionalOverride.ympe,
                        )}{" "}
                        -{" "}
                        {formatWholeDollars(
                          config.pensionPlanAdditionalOverride.yampe,
                        )}
                      </div>
                    </td>
                    <td className="py-1 text-right align-top w-20">
                      {formatPercent(config.pensionPlanAdditionalOverride.rate)}
                    </td>
                    <td className="py-1 text-right font-medium align-top w-20">
                      {formatWholeDollars(provincialPensionAdditionalAmount)}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* Provincial parental insurance (e.g., Quebec QPIP) */}
        {config.parentalInsurance && (
          <div className="mt-6 pt-4 border-t border-border">
            <h4 className="font-semibold text-base mb-3">
              {config.parentalInsurance.name}
            </h4>
            <table className="w-full text-left text-sm">
              <tbody>
                <tr>
                  <td className="py-1 text-muted-foreground">
                    <div>{config.parentalInsurance.shortName}</div>
                    <div className="text-xs text-muted-foreground/70">
                      <Trans>First</Trans>{" "}
                      {formatWholeDollars(config.parentalInsurance.maxEarnings)}
                    </div>
                  </td>
                  <td className="py-1 text-right align-top w-20">
                    {formatPercent(config.parentalInsurance.rate)}
                  </td>
                  <td className="py-1 text-right font-medium align-top w-20">
                    {formatWholeDollars(parentalInsuranceAmount)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Overall Total */}
      <div className="mt-6 pt-4 border-t-2 border-border">
        <div className="flex justify-between items-center text-lg font-bold">
          <span>
            <Trans>Total {provinceName} Tax</Trans>
          </span>
          <span>{formatWholeDollars(totalProvincialTax)}</span>
        </div>
      </div>
    </div>
  );
}

interface TaxDetailsProps {
  config: TaxYearProvinceConfig;
  income: number;
  setIncome: (income: number) => void;
  province: string;
  setProvince: (province: string) => void;
  year: SupportedYear;
  setYear: (year: SupportedYear) => void;
}

function TaxDetails({
  config,
  income,
  setIncome,
  province,
  setProvince,
  year,
  setYear,
}: TaxDetailsProps) {
  const provinceName = PROVINCE_NAMES[config.province] || config.province;
  const calculation = calculateDetailedTax(
    income,
    config.province,
    config.year,
  );
  const taxableBreakdown = getTaxableIncomeBreakdown(calculation, config);

  return (
    <div id="tax-details" className="mt-16 scroll-mt-8">
      <h2 className="text-2xl font-bold text-center mb-2">
        <Trans>
          Tax Details for {provinceName} ({config.year})
        </Trans>
      </h2>
      <p className="text-center text-foreground/60 mb-6">
        <Trans>All the taxes that apply to your income</Trans>
      </p>

      <div className="mb-8">
        <TaxCalculatorForm
          income={income}
          setIncome={setIncome}
          province={province}
          setProvince={setProvince}
          year={year}
          setYear={setYear}
        />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <FederalTaxCard
          config={config.federal}
          provincialConfig={config.provincial}
          taxableBreakdown={taxableBreakdown}
          calculation={calculation}
        />
        <ProvincialTaxCard
          provinceName={provinceName}
          config={config.provincial}
          income={income}
          taxableBreakdown={taxableBreakdown}
          calculation={calculation}
        />
      </div>
    </div>
  );
}

const DEFAULT_INCOME = 100000;
const DEFAULT_PROVINCE = "ontario";
const DEFAULT_YEAR: SupportedYear = getDefaultYear();

function TaxCalculatorContent() {
  const { t, i18n } = useLingui();
  const searchParams = useSearchParams();
  const router = useRouter();

  // Initialize state from URL params or defaults
  const initialIncome = (() => {
    const incomeParam = searchParams.get("income");
    if (incomeParam) {
      const parsed = Number(incomeParam);
      if (!isNaN(parsed) && parsed > 0) return parsed;
    }
    return DEFAULT_INCOME;
  })();

  const initialProvince = (() => {
    const provinceParam = searchParams.get("province")?.toUpperCase();
    if (provinceParam && CODE_TO_PROVINCE[provinceParam]) {
      return CODE_TO_PROVINCE[provinceParam];
    }
    return DEFAULT_PROVINCE;
  })();

  const initialYear = (() => {
    const yearParam = searchParams.get("year");
    const supportedYears = getSupportedYears();
    if (yearParam && supportedYears.includes(yearParam as SupportedYear)) {
      return yearParam as SupportedYear;
    }
    return DEFAULT_YEAR;
  })();

  const [income, setIncome] = useState<number>(initialIncome);
  const [province, setProvince] = useState<string>(initialProvince);
  const [year, setYear] = useState<SupportedYear>(initialYear);

  // Update URL when income, province, or year changes
  useEffect(() => {
    const params = new URLSearchParams();
    params.set("province", PROVINCE_TO_CODE[province] || "ON");
    params.set("income", income.toString());
    params.set("year", year);

    const newUrl = `${window.location.pathname}?${params.toString()}`;
    router.replace(newUrl, { scroll: false });
  }, [income, province, year, router]);

  const taxConfig = useMemo(() => {
    return getTaxConfig(year, province);
  }, [year, province]);

  const detailedCalculation = useMemo(() => {
    if (income <= 0) return null;
    return calculateDetailedTax(income, province, year);
  }, [income, province, year]);

  const breakdown = useMemo(() => {
    if (!detailedCalculation) return null;
    return calculatePersonalTaxBreakdown(detailedCalculation, province, year);
  }, [detailedCalculation, province, year]);

  return (
    <PageContent>
      <Section>
        <div className="text-center mb-8">
          <H1>{t`Where Your Tax Dollars Go`}</H1>
          <p className="text-lg text-foreground/60 mt-4 max-w-3xl mx-auto">
            {t`Enter your income to see a personalized breakdown of how much you contribute to different government services and programs.`}
          </p>
        </div>

        <TaxCalculatorForm
          income={income}
          setIncome={setIncome}
          province={province}
          setProvince={setProvince}
          year={year}
          setYear={setYear}
        />

        {detailedCalculation && (
          <>
            <div className="mt-8">
              <TaxSummary taxCalculation={detailedCalculation} />
            </div>

            <div className="mt-6 text-center">
              <a
                href="#tax-details"
                className="inline-flex items-center gap-2 text-primary hover:underline"
                onClick={(e) => {
                  e.preventDefault();
                  document
                    .getElementById("tax-details")
                    ?.scrollIntoView({ behavior: "smooth" });
                }}
              >
                <Trans>View detailed tax breakdown</Trans>
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M12 5v14M19 12l-7 7-7-7" />
                </svg>
              </a>
            </div>

            <a
              href={localizedPath(
                `/tax/simulator?income=${income}&province=${PROVINCE_TO_CODE[province] || "ON"}&year=${year}`,
                i18n.locale,
              )}
              className="mt-8 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-border bg-card p-5 hover:border-primary transition-colors group"
            >
              <div>
                <div className="font-display font-bold text-lg">
                  <Trans>What if the tax rules were different?</Trans>
                </div>
                <p className="text-sm text-foreground/60 mt-1">
                  <Trans>
                    Rewrite the brackets in the Tax Simulator, compare your plan
                    with current law, and share it.
                  </Trans>
                </p>
              </div>
              <span className="text-primary font-medium whitespace-nowrap group-hover:underline">
                <Trans>Try the Tax Simulator →</Trans>
              </span>
            </a>

            {breakdown ? (
              <>
                <div className="mt-12">
                  <CombinedSpendingChart
                    data={breakdown.combinedChartData}
                    title={t`Where Your Tax Dollars Go`}
                    totalAmount={breakdown.taxCalculation.totalTax}
                  />
                </div>

                <div className="mt-12 bg-card p-6 rounded-lg">
                  <H2>{t`Understanding Your Tax Contribution`}</H2>
                  <div className="mt-4 space-y-3 text-sm text-foreground/60">
                    <p>
                      {t`This visualization shows how your income tax contributions are allocated across different government programs and services based on current government spending patterns. Amounts under $20 are grouped into "Other" for conciseness.`}
                    </p>
                    <p>
                      {t`Your tax contributions are approximated based on employment income. Deductions such as basic personal amount are estimated and included. Other sources of income, such as self-employment, investment income, and capital gains, are not included in the calculations. Deductions such as RRSP and FHSA contributions are also not included.`}{" "}
                      <Trans>
                        Tax calculations are based on {year} federal and
                        provincial tax brackets.
                      </Trans>
                    </p>
                    <p>
                      {t`Government spending is based on 2023-2024 fiscal spending. Attempts have been made to merge similar categories across federal and provincial spending.`}
                    </p>
                    <p>
                      <Trans>
                        For further breakdowns of spending, see{" "}
                        <a
                          href={localizedPath("/federal/spending", i18n.locale)}
                          className="underline"
                        >
                          Federal
                        </a>{" "}
                        and{" "}
                        <a
                          href={localizedPath(
                            province === "alberta" ? "/alberta" : "/ontario",
                            i18n.locale,
                          )}
                          className="underline"
                        >
                          Provincial
                        </a>{" "}
                        spending pages.
                      </Trans>
                    </p>
                  </div>
                </div>
              </>
            ) : (
              <div className="mt-12 bg-card p-6 rounded-lg border border-border">
                <div className="flex items-start gap-4">
                  <div className="flex-shrink-0 w-10 h-10 rounded-full bg-muted flex items-center justify-center">
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      width="20"
                      height="20"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="text-muted-foreground"
                    >
                      <circle cx="12" cy="12" r="10" />
                      <line x1="12" y1="16" x2="12" y2="12" />
                      <line x1="12" y1="8" x2="12.01" y2="8" />
                    </svg>
                  </div>
                  <div>
                    <h3 className="font-semibold text-lg mb-2">
                      <Trans>Spending Breakdown Coming Soon</Trans>
                    </h3>
                    <p className="text-foreground/60">
                      <Trans>
                        Spending data is not yet available for this province and
                        year combination. The income tax calculation above is
                        still accurate based on {year} tax rates.
                      </Trans>
                    </p>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </Section>

      {taxConfig && (
        <TaxDetails
          config={taxConfig}
          income={income}
          setIncome={setIncome}
          province={province}
          setProvince={setProvince}
          year={year}
          setYear={setYear}
        />
      )}

      {detailedCalculation && (
        <Section>
          <JurisdictionComparisonChart
            income={income}
            year={year}
            selectedProvince={province}
          />
        </Section>
      )}

      <Section>
        <hr></hr>
        <p className="mt-6 text-center text-sm text-foreground/60">
          Built by{" "}
          <a
            href="https://www.linkedin.com/in/ruchishshah/"
            target="_blank"
            className="underline"
          >
            Ru
          </a>
        </p>
      </Section>
    </PageContent>
  );
}

export default function TaxCalculatorPage() {
  return (
    <Suspense fallback={null}>
      <TaxCalculatorContent />
    </Suspense>
  );
}
