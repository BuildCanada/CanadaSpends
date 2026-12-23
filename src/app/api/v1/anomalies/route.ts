import { NextRequest } from "next/server";
import {
  anomaliesToCsv,
  csvResponse,
  errorResponse,
  jsonEnvelope,
  markdownResponse,
  optionsResponse,
  parseAnomalyCategory,
  parseBooleanFlag,
  parseFormat,
  parseLevel,
  parsePositiveInt,
  parseSeverity,
  queryAnomalies,
} from "../_shared";

export async function OPTIONS() {
  return optionsResponse();
}

export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams;

  const levelParsed = parseLevel(sp.get("level"));
  if (levelParsed.error) {
    return errorResponse(levelParsed.error, 400);
  }

  const severityParsed = parseSeverity(sp.get("severity"));
  if (severityParsed.error) {
    return errorResponse(severityParsed.error, 400);
  }

  const categoryParsed = parseAnomalyCategory(sp.get("category"));
  if (categoryParsed.error) {
    return errorResponse(categoryParsed.error, 400);
  }

  const formatParsed = parseFormat(
    sp.get("format"),
    ["json", "csv", "markdown"] as const,
    "json",
  );
  if (formatParsed.error) {
    return errorResponse(formatParsed.error, 400);
  }

  const limitParsed = parsePositiveInt(sp.get("limit"), {
    defaultValue: 25,
    min: 1,
    max: 100,
    name: "limit",
  });
  if (limitParsed.error) {
    return errorResponse(limitParsed.error, 400);
  }

  const includeGranular = parseBooleanFlag(sp.get("includeGranular"), false);

  try {
    const { brief, formatMarkdown } = await queryAnomalies({
      level: levelParsed.value,
      severity: severityParsed.value,
      category: categoryParsed.value,
      includeGranular,
      limit: limitParsed.value,
    });

    if (formatParsed.value === "csv") {
      return csvResponse(
        anomaliesToCsv(brief.leads),
        "canada-spends-anomalies.csv",
      );
    }

    if (formatParsed.value === "markdown") {
      return markdownResponse(formatMarkdown(), "canada-spends-anomalies.md");
    }

    return jsonEnvelope(
      {
        totalLeads: brief.totalLeads,
        macroLeadsCount: brief.macroLeadsCount,
        granularLeadsCount: brief.granularLeadsCount,
        jurisdictionsAnalyzed: brief.jurisdictionsAnalyzed,
        filters: {
          level: levelParsed.value ?? null,
          severity: severityParsed.value ?? null,
          category: categoryParsed.value ?? null,
          includeGranular,
          limit: limitParsed.value,
        },
        leads: brief.leads,
      },
      brief.leads.length,
    );
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : "Failed to compute spending anomalies.";
    return errorResponse(message, 502);
  }
}
