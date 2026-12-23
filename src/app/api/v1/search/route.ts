import { NextRequest } from "next/server";
import {
  csvResponse,
  errorResponse,
  executeFederalSearch,
  federalRecordsToCsv,
  jsonEnvelope,
  optionsResponse,
  parseFormat,
  parseOptionalNumber,
  parsePositiveInt,
  resolveFederalSortBy,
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

  const awardTypeRaw = sp.get("award_type")?.trim().toLowerCase() || undefined;
  if (awardTypeRaw && awardTypeRaw !== "grant" && awardTypeRaw !== "contract") {
    return errorResponse(
      `Invalid award_type "${awardTypeRaw}". Expected "grant" or "contract".`,
      400,
    );
  }

  const minAmountParsed = parseOptionalNumber(
    sp.get("min_amount"),
    "min_amount",
  );
  if (minAmountParsed.error) {
    return errorResponse(minAmountParsed.error, 400);
  }

  const maxAmountParsed = parseOptionalNumber(
    sp.get("max_amount"),
    "max_amount",
  );
  if (maxAmountParsed.error) {
    return errorResponse(maxAmountParsed.error, 400);
  }

  if (
    minAmountParsed.value !== undefined &&
    maxAmountParsed.value !== undefined &&
    minAmountParsed.value > maxAmountParsed.value
  ) {
    return errorResponse("min_amount cannot exceed max_amount.", 400);
  }

  const sortResolved = resolveFederalSortBy(sp.get("sort"));
  if (sortResolved.error) {
    return errorResponse(sortResolved.error, 400);
  }

  const pageParsed = parsePositiveInt(sp.get("page"), {
    defaultValue: 1,
    min: 1,
    max: 1000,
    name: "page",
  });
  if (pageParsed.error) {
    return errorResponse(pageParsed.error, 400);
  }

  const perPageParsed = parsePositiveInt(sp.get("per_page"), {
    defaultValue: 20,
    min: 1,
    max: 100,
    name: "per_page",
  });
  if (perPageParsed.error) {
    return errorResponse(perPageParsed.error, 400);
  }

  const payers = sp
    .getAll("payer")
    .map((s) => s.trim())
    .filter(Boolean);
  const recipients = sp
    .getAll("recipient")
    .map((s) => s.trim())
    .filter(Boolean);

  try {
    const result = await executeFederalSearch({
      q: sp.get("q") ?? undefined,
      payers,
      recipients,
      awardType: awardTypeRaw,
      fiscalYear: sp.get("fiscal_year") ?? undefined,
      minAmount: minAmountParsed.value,
      maxAmount: maxAmountParsed.value,
      province: sp.get("province") ?? undefined,
      country: sp.get("country") ?? undefined,
      sort: sp.get("sort") ?? undefined,
      page: pageParsed.value,
      perPage: perPageParsed.value,
    });

    if (formatParsed.value === "csv") {
      const csv = federalRecordsToCsv(result.records);
      return csvResponse(csv, "canada-spends-federal-search.csv");
    }

    return jsonEnvelope(
      {
        query: result.query,
        found: result.found,
        totalPages: result.totalPages,
        searchTimeMs: result.searchTimeMs,
        records: result.records,
        facets: result.facets,
      },
      result.records.length,
    );
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Federal spending search failed.";
    return errorResponse(message, 502);
  }
}
