import { JurisdictionLevel } from "@/lib/budgets/schema";

export type AnomalyCategory =
  | "yoy_department_surge"
  | "yoy_total_spending_jump"
  | "per_capita_peer_outlier"
  | "debt_service_burden"
  | "deficit_pressure"
  | "property_tax_outlier"
  | "data_reconciliation_drift"
  | "granular_large_award"
  | "granular_vendor_concentration";

export type AnomalySeverity = "high" | "medium" | "low";

export interface AnomalyCitation {
  label: string;
  url: string;
  recordId?: string;
}

export interface SpendingAnomaly {
  id: string;
  category: AnomalyCategory;
  severity: AnomalySeverity;
  score: number;
  level: JurisdictionLevel;
  jurisdictionId: string;
  jurisdictionName: string;
  financialYear: string;
  headline: string;
  summary: string;
  metricValue: number;
  metricFormatted: string;
  baselineValue?: number;
  baselineFormatted?: string;
  deltaPct?: number;
  contentAngle: string;
  caveat: string;
  citations: AnomalyCitation[];
  webPath: string;
}

export interface ContentLeadBrief {
  generatedAt: string;
  totalLeads: number;
  macroLeadsCount: number;
  granularLeadsCount: number;
  jurisdictionsAnalyzed: number;
  leads: SpendingAnomaly[];
}

export interface MacroAnomalyOptions {
  level?: JurisdictionLevel;
  severity?: AnomalySeverity;
  category?: AnomalyCategory;
  limit?: number;
  includeDataAudit?: boolean;
}

export interface GranularAnomalyOptions {
  fiscalYear?: string;
  awardType?: "grant" | "contract";
  minAmount?: number;
  limit?: number;
}
