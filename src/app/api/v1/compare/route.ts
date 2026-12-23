import { NextRequest } from "next/server";
import {
  buildComparisonMatrix,
  comparisonToCsv,
  csvResponse,
  errorResponse,
  jsonEnvelope,
  optionsResponse,
  parseBooleanFlag,
  parseFormat,
  parseLevel,
} from "../_shared";

export async function OPTIONS() {
  return optionsResponse();
}

export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams;

  const formatParsed = parseFormat(
    sp.get("format"),
    ["json", "csv"] as const,
    "json",
  );
  if (formatParsed.error) {
    return errorResponse(formatParsed.error, 400);
  }

  const idsParam = sp.get("ids")?.trim() || "";
  const ids = idsParam
    ? idsParam
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : undefined;

  const levelParsed = parseLevel(sp.get("level"));
  if (levelParsed.error) {
    return errorResponse(levelParsed.error, 400);
  }

  const province = sp.get("province")?.trim() || undefined;
  const year = sp.get("year")?.trim() || undefined;
  if (year && !/^\d{4}$/.test(year)) {
    return errorResponse(
      `Invalid year "${year}". Expected a 4-digit year such as 2024 or 2025.`,
      400,
    );
  }

  const rawLatest = sp.get("latest") ?? sp.get("latestOnly");
  const latestOnly =
    rawLatest !== null ? parseBooleanFlag(rawLatest, true) : undefined;

  if (!ids && !levelParsed.value) {
    return errorResponse(
      "Provide either comma-separated `ids` (e.g. ?ids=provincial/ontario/2025,provincial/alberta/2025) or a peer group `level` (e.g. ?level=municipal&year=2024).",
      400,
    );
  }

  const comparison = buildComparisonMatrix({
    ids,
    level: levelParsed.value,
    province,
    year,
    latestOnly,
  });

  if (comparison.matrix.length === 0) {
    return errorResponse(
      "No matching jurisdictions found for the requested comparison parameters.",
      404,
      {
        requestedIds: ids ?? [],
        unresolvedIds: comparison.unresolvedIds,
        level: levelParsed.value ?? null,
        province: province ?? null,
        year: year ?? null,
      },
    );
  }

  if (formatParsed.value === "csv") {
    const csv = comparisonToCsv(comparison);
    const label = levelParsed.value ?? "custom";
    return csvResponse(csv, `canada-spends-compare-${label}.csv`);
  }

  return jsonEnvelope(
    {
      comparedIds: comparison.comparedIds,
      unresolvedIds: comparison.unresolvedIds,
      peerStats: comparison.peerStats,
      matrix: comparison.matrix,
    },
    comparison.matrix.length,
  );
}
