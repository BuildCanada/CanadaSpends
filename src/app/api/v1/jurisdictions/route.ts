import { NextRequest } from "next/server";
import { loadAllJurisdictions } from "@/lib/budgets/loader";
import {
  csvResponse,
  errorResponse,
  jsonEnvelope,
  jurisdictionsToCsv,
  optionsResponse,
  parseBooleanFlag,
  parseFormat,
  parseLevel,
  serializeJurisdictionSummary,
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

  const formatParsed = parseFormat(
    sp.get("format"),
    ["json", "csv"] as const,
    "json",
  );
  if (formatParsed.error) {
    return errorResponse(formatParsed.error, 400);
  }

  const province = sp.get("province")?.trim() || undefined;
  const year = sp.get("year")?.trim() || undefined;
  if (year && !/^\d{4}$/.test(year)) {
    return errorResponse(
      `Invalid year "${year}". Expected a 4-digit year such as 2024 or 2025.`,
      400,
    );
  }

  const latestOnly = parseBooleanFlag(
    sp.get("latest") ?? sp.get("latestOnly"),
    false,
  );

  const items = loadAllJurisdictions({
    level: levelParsed.value,
    province,
    year,
    latestOnly,
  });

  if (formatParsed.value === "csv") {
    const csv = jurisdictionsToCsv(items);
    const suffix = levelParsed.value ?? "all";
    return csvResponse(csv, `canada-spends-jurisdictions-${suffix}.csv`);
  }

  const jurisdictions = items.map(serializeJurisdictionSummary);

  return jsonEnvelope(
    {
      filters: {
        level: levelParsed.value ?? null,
        province: province ?? null,
        year: year ?? null,
        latest: latestOnly,
      },
      jurisdictions,
    },
    jurisdictions.length,
  );
}
