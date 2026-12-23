import { NextRequest } from "next/server";
import {
  getJurisdictionByKey,
  loadAllJurisdictions,
} from "@/lib/budgets/loader";
import {
  csvResponse,
  errorResponse,
  getAvailableYearsForJurisdiction,
  getJurisdictionSankeyWithFederalFallback,
  jsonEnvelope,
  jurisdictionDetailToCsv,
  normalizeSlugParam,
  optionsResponse,
  parseBooleanFlag,
  parseFormat,
  parseLevel,
  serializeJurisdictionSummary,
} from "../../../_shared";

export async function OPTIONS() {
  return optionsResponse();
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ level: string; slug: string }> },
) {
  const { level: rawLevel, slug: rawSlug } = await context.params;
  const sp = request.nextUrl.searchParams;

  const levelParsed = parseLevel(rawLevel);
  if (!levelParsed.value) {
    return errorResponse(
      levelParsed.error ?? `Invalid level "${rawLevel}".`,
      400,
    );
  }

  const formatParsed = parseFormat(
    sp.get("format"),
    ["json", "csv"] as const,
    "json",
  );
  if (formatParsed.error) {
    return errorResponse(formatParsed.error, 400);
  }

  const normalizedSlug = normalizeSlugParam(rawSlug);
  const year = sp.get("year")?.trim() || null;
  const includeSankey = parseBooleanFlag(sp.get("includeSankey"), false);

  const jurisdiction = getJurisdictionByKey(
    levelParsed.value,
    normalizedSlug,
    year,
  );

  if (!jurisdiction) {
    const availableAtLevel = loadAllJurisdictions({
      level: levelParsed.value,
      latestOnly: true,
    }).map((j) =>
      j.level === "municipal" ? `${j.province}--${j.slug}` : j.slug,
    );

    return errorResponse(
      `Jurisdiction "${levelParsed.value}/${rawSlug}"${year ? ` (year ${year})` : ""} not found.`,
      404,
      {
        level: levelParsed.value,
        requestedSlug: rawSlug,
        requestedYear: year,
        availableSlugs: availableAtLevel,
      },
    );
  }

  if (formatParsed.value === "csv") {
    const csv = jurisdictionDetailToCsv(jurisdiction);
    const filename = `canada-spends-${jurisdiction.level}-${jurisdiction.slug}-${jurisdiction.year}.csv`;
    return csvResponse(csv, filename);
  }

  const availableYears = getAvailableYearsForJurisdiction(jurisdiction);
  const citations =
    jurisdiction.sources.length > 0
      ? jurisdiction.sources
      : jurisdiction.sourceUrl
        ? [
            {
              label: `${jurisdiction.name} (${jurisdiction.financialYear})`,
              url: jurisdiction.sourceUrl,
            },
          ]
        : [];

  const payload: Record<string, unknown> = {
    jurisdiction: serializeJurisdictionSummary(jurisdiction),
    availableYears,
    departments: jurisdiction.departments,
    revenueStreams: jurisdiction.revenueStreams,
    citations,
    methodology: jurisdiction.methodology ?? null,
  };

  if (includeSankey) {
    payload.sankey = getJurisdictionSankeyWithFederalFallback(jurisdiction);
  }

  return jsonEnvelope(payload, 1);
}
