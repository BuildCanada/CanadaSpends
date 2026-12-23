import {
  API_SOURCE,
  buildComparisonMatrix,
  executeFederalSearch,
  getAvailableYearsForJurisdiction,
  normalizeSlugParam,
  parseAnomalyCategory,
  parseLevel,
  parseSeverity,
  queryAnomalies,
  resolveFederalSortBy,
  serializeJurisdictionSummary,
  toFullWebUrl,
  VALID_ANOMALY_CATEGORIES,
  VALID_LEVELS,
  VALID_SEVERITIES,
} from "@/app/api/v1/_shared";
import { buildLlmsTxt, buildOpenApiSpec } from "@/app/api/v1/_spec";
import {
  getJurisdictionByKey,
  loadAllJurisdictions,
  validateAllJurisdictions,
} from "@/lib/budgets/loader";
import { BASE_URL } from "@/lib/constants";

export const SUPPORTED_PROTOCOL_VERSIONS = [
  "2025-03-26",
  "2024-11-05",
] as const;
export const DEFAULT_PROTOCOL_VERSION = "2025-03-26";

export const MCP_SERVER_INFO = {
  name: "canadaspends-mcp",
  version: "1.0.0",
} as const;

export const MCP_SERVER_INSTRUCTIONS =
  "Query Canadian federal, provincial, and municipal public-accounts budgets, compare jurisdictions per capita, search 2.5M+ federal grants and proactive-disclosure contracts, detect source-cited spending anomalies, and run deterministic accounting audits. Always cite the official primary government source URL returned in every tool response alongside the Canada Spends link.";

export type JsonRpcId = string | number | null;

export interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: JsonRpcId;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcErrorObject {
  code: number;
  message: string;
  data?: unknown;
}

export interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: JsonRpcId;
  result?: unknown;
  error?: JsonRpcErrorObject;
}

export const JSON_RPC_ERROR = {
  PARSE_ERROR: -32700,
  INVALID_REQUEST: -32600,
  METHOD_NOT_FOUND: -32601,
  INVALID_PARAMS: -32602,
  INTERNAL_ERROR: -32603,
  RESOURCE_NOT_FOUND: -32002,
} as const;

export interface McpToolDefinition {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: {
    readOnlyHint: boolean;
    destructiveHint: boolean;
    idempotentHint: boolean;
    openWorldHint: boolean;
  };
}

export interface McpResourceDefinition {
  uri: string;
  name: string;
  description: string;
  mimeType: string;
}

export const MCP_TOOLS: readonly McpToolDefinition[] = [
  {
    name: "list_jurisdictions",
    title: "List Canadian Government Budgets",
    description:
      "List normalized Canadian federal, provincial, and municipal budgets with revenue, spending, surplus/deficit, per-capita spending, debt-interest share, population, primary government source URL, and Canada Spends web URL.",
    inputSchema: {
      type: "object",
      properties: {
        level: {
          type: "string",
          enum: [...VALID_LEVELS],
          description: "Filter by government level.",
        },
        province: {
          type: "string",
          description:
            "Filter by province slug (e.g. 'ontario', 'alberta', 'british-columbia', or 'canada').",
        },
        year: {
          type: "string",
          description: "Filter by 4-digit year key (e.g. '2025', '2024').",
        },
        latestOnly: {
          type: "boolean",
          description:
            "When true, return only the most recent available fiscal year per jurisdiction.",
          default: false,
        },
      },
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: "get_jurisdiction_budget",
    title: "Get Jurisdiction Budget Detail",
    description:
      "Fetch the full normalized Public Accounts budget for one Canadian jurisdiction, including revenue streams, spending departments/ministries, per-capita figures, debt metrics, available fiscal years, and primary government citations. Municipal slugs support both 'toronto' and 'ontario--toronto'.",
    inputSchema: {
      type: "object",
      required: ["level", "slug"],
      properties: {
        level: {
          type: "string",
          enum: [...VALID_LEVELS],
          description:
            "Government level ('federal', 'provincial', or 'municipal').",
        },
        slug: {
          type: "string",
          description:
            "Jurisdiction slug (e.g. 'canada', 'ontario', 'alberta', 'toronto', or 'ontario--toronto').",
        },
        year: {
          type: "string",
          description:
            "Optional fiscal year key (e.g. '2025', '2024') or label (e.g. '2024-25'). Defaults to latest.",
        },
        includeDepartments: {
          type: "boolean",
          description:
            "Whether to include the spending departments/ministries breakdown (default true).",
          default: true,
        },
      },
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: "compare_jurisdictions",
    title: "Compare Jurisdictions Side-by-Side",
    description:
      "Build a side-by-side fiscal comparison matrix across explicit jurisdiction IDs (e.g. ['provincial/ontario/2025', 'provincial/alberta/2025']) or a peer level ('provincial', 'municipal', 'federal'), including per-capita spending, revenue, surplus/deficit, debt-interest share, property tax per capita, peer averages/medians, and primary source URLs.",
    inputSchema: {
      type: "object",
      properties: {
        ids: {
          type: "array",
          items: { type: "string" },
          description:
            "Jurisdiction IDs to compare (e.g. ['provincial/ontario/2025', 'provincial/alberta/2025']).",
        },
        level: {
          type: "string",
          enum: [...VALID_LEVELS],
          description: "Peer group level to compare when 'ids' is omitted.",
        },
        province: {
          type: "string",
          description: "Optional province filter when comparing by level.",
        },
        year: {
          type: "string",
          description: "Optional 4-digit year filter when comparing by level.",
        },
        latestOnly: {
          type: "boolean",
          description:
            "When comparing by level without year, defaults to true (latest year per jurisdiction).",
        },
      },
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: "search_federal_spending",
    title: "Search 2.5M+ Federal Spending Records",
    description:
      "Search the live 2.5M-record Typesense index of Canadian federal grants, contributions, and proactive disclosure contracts with payer, recipient, award type, fiscal year, and minimum amount filters, returning matching records, facets, and official source URLs.",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description:
            "Full-text search query across recipient, program, and description (defaults to '*').",
        },
        payer: {
          type: "string",
          description: "Federal department or agency name (partial or full).",
        },
        recipient: {
          type: "string",
          description: "Vendor or grant recipient name (partial or full).",
        },
        awardType: {
          type: "string",
          enum: ["grant", "contract"],
          description: "Filter by award type ('grant' or 'contract').",
        },
        fiscalYear: {
          type: "string",
          description: "Federal fiscal year (e.g. '2023-2024' or '2023-24').",
        },
        minAmount: {
          type: "number",
          minimum: 0,
          description: "Minimum award amount in CAD dollars.",
        },
        sort: {
          type: "string",
          enum: ["relevance", "amount_desc", "amount_asc"],
          description: "Sort order (default 'relevance').",
        },
        limit: {
          type: "integer",
          minimum: 1,
          maximum: 100,
          default: 20,
          description: "Maximum number of records to return (1–100).",
        },
      },
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
  },
  {
    name: "find_spending_anomalies",
    title: "Find Source-Cited Spending Anomalies",
    description:
      "Run deterministic spending anomaly detection across Canadian federal, provincial, and municipal budgets (and optionally live federal grant/contract records) to surface year-over-year surges, per-capita peer outliers, debt-service pressures, and journalist story angles with primary citations and caveats.",
    inputSchema: {
      type: "object",
      properties: {
        level: {
          type: "string",
          enum: [...VALID_LEVELS],
          description: "Filter anomalies by government level.",
        },
        severity: {
          type: "string",
          enum: [...VALID_SEVERITIES],
          description:
            "Filter anomalies by severity ('high', 'medium', 'low').",
        },
        category: {
          type: "string",
          enum: [...VALID_ANOMALY_CATEGORIES],
          description: "Filter anomalies by specific anomaly category.",
        },
        includeGranular: {
          type: "boolean",
          default: false,
          description:
            "When true, also scan live federal Typesense awards for large-award and vendor-concentration anomalies.",
        },
        limit: {
          type: "integer",
          minimum: 1,
          maximum: 100,
          default: 25,
          description: "Maximum number of anomalies to return (1–100).",
        },
      },
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
  },
  {
    name: "audit_budget_data",
    title: "Audit Budget Accounting Integrity",
    description:
      "Run deterministic accounting and reconciliation checks across all provincial and municipal budget datasets (verifying leaf sums against headline totals, summary vs Sankey drift, source URL validity, and strict numeric typing).",
    inputSchema: {
      type: "object",
      properties: {
        strict: {
          type: "boolean",
          default: false,
          description:
            "When true, enforce strict <= 0.5% reconciliation tolerances and reject stringified totals.",
        },
        level: {
          type: "string",
          enum: ["provincial", "municipal"],
          description:
            "Optional filter to audit only provincial or municipal datasets.",
        },
      },
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
];

export const MCP_RESOURCES: readonly McpResourceDefinition[] = [
  {
    uri: "canadaspends://jurisdictions",
    name: "Canada Spends Jurisdictions Index",
    description:
      "Normalized JSON index of all federal, provincial, and municipal budgets with per-capita metrics and primary source citations.",
    mimeType: "application/json",
  },
  {
    uri: "canadaspends://openapi",
    name: "Canada Spends OpenAPI 3.1.0 Specification",
    description:
      "Complete OpenAPI 3.1.0 schema documenting every /api/v1/* REST endpoint and the /api/mcp Streamable HTTP endpoint.",
    mimeType: "application/json",
  },
  {
    uri: "canadaspends://llms",
    name: "Canada Spends llms.txt Directory",
    description:
      "AI-readable directory of Canada Spends datasets, REST API endpoints, MCP tools, citation guidelines, and live jurisdiction coverage.",
    mimeType: "text/plain",
  },
];

function makeResult(id: JsonRpcId, result: unknown): JsonRpcResponse {
  return {
    jsonrpc: "2.0",
    id,
    result,
  };
}

function makeError(
  id: JsonRpcId,
  code: number,
  message: string,
  data?: unknown,
): JsonRpcResponse {
  return {
    jsonrpc: "2.0",
    id,
    error: {
      code,
      message,
      ...(data !== undefined ? { data } : {}),
    },
  };
}

function makeToolResult(
  payload: Record<string, unknown>,
  isError = false,
): {
  content: Array<{ type: "text"; text: string }>;
  structuredContent: Record<string, unknown>;
  isError: boolean;
} {
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(payload, null, 2),
      },
    ],
    structuredContent: payload,
    isError,
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asOptionalString(
  args: Record<string, unknown>,
  key: string,
): { value?: string; error?: string } {
  const val = args[key];
  if (val === undefined || val === null) return {};
  if (typeof val !== "string") {
    return { error: `Argument "${key}" must be a string.` };
  }
  const trimmed = val.trim();
  return trimmed ? { value: trimmed } : {};
}

function asOptionalBoolean(
  args: Record<string, unknown>,
  key: string,
): { value?: boolean; error?: string } {
  const val = args[key];
  if (val === undefined || val === null) return {};
  if (typeof val !== "boolean") {
    return { error: `Argument "${key}" must be a boolean.` };
  }
  return { value: val };
}

function asOptionalNumber(
  args: Record<string, unknown>,
  key: string,
  options?: { min?: number; max?: number; integer?: boolean },
): { value?: number; error?: string } {
  const val = args[key];
  if (val === undefined || val === null) return {};
  if (typeof val !== "number" || !Number.isFinite(val)) {
    return { error: `Argument "${key}" must be a finite number.` };
  }
  if (options?.integer && !Number.isInteger(val)) {
    return { error: `Argument "${key}" must be an integer.` };
  }
  if (options?.min !== undefined && val < options.min) {
    return { error: `Argument "${key}" must be >= ${options.min}.` };
  }
  if (options?.max !== undefined && val > options.max) {
    return { error: `Argument "${key}" must be <= ${options.max}.` };
  }
  return { value: val };
}

async function executeToolCall(
  name: string,
  rawArgs: Record<string, unknown>,
): Promise<
  | { ok: true; result: ReturnType<typeof makeToolResult> }
  | { ok: false; code: number; message: string }
> {
  switch (name) {
    case "list_jurisdictions": {
      const levelStr = asOptionalString(rawArgs, "level");
      if (levelStr.error) {
        return {
          ok: false,
          code: JSON_RPC_ERROR.INVALID_PARAMS,
          message: levelStr.error,
        };
      }
      const levelParsed = parseLevel(levelStr.value);
      if (levelParsed.error) {
        return {
          ok: false,
          code: JSON_RPC_ERROR.INVALID_PARAMS,
          message: levelParsed.error,
        };
      }

      const province = asOptionalString(rawArgs, "province");
      if (province.error) {
        return {
          ok: false,
          code: JSON_RPC_ERROR.INVALID_PARAMS,
          message: province.error,
        };
      }
      const year = asOptionalString(rawArgs, "year");
      if (year.error) {
        return {
          ok: false,
          code: JSON_RPC_ERROR.INVALID_PARAMS,
          message: year.error,
        };
      }
      const latestOnly = asOptionalBoolean(rawArgs, "latestOnly");
      if (latestOnly.error) {
        return {
          ok: false,
          code: JSON_RPC_ERROR.INVALID_PARAMS,
          message: latestOnly.error,
        };
      }

      const items = loadAllJurisdictions({
        level: levelParsed.value,
        province: province.value,
        year: year.value,
        latestOnly: latestOnly.value ?? false,
      });

      const jurisdictions = items.map(serializeJurisdictionSummary);
      return {
        ok: true,
        result: makeToolResult({
          source: API_SOURCE,
          generatedAt: new Date().toISOString(),
          count: jurisdictions.length,
          jurisdictions,
        }),
      };
    }

    case "get_jurisdiction_budget": {
      const levelStr = asOptionalString(rawArgs, "level");
      if (levelStr.error || !levelStr.value) {
        return {
          ok: false,
          code: JSON_RPC_ERROR.INVALID_PARAMS,
          message: levelStr.error ?? 'Missing required argument "level".',
        };
      }
      const levelParsed = parseLevel(levelStr.value);
      if (!levelParsed.value) {
        return {
          ok: false,
          code: JSON_RPC_ERROR.INVALID_PARAMS,
          message: levelParsed.error ?? `Invalid level "${levelStr.value}".`,
        };
      }

      const slugStr = asOptionalString(rawArgs, "slug");
      if (slugStr.error || !slugStr.value) {
        return {
          ok: false,
          code: JSON_RPC_ERROR.INVALID_PARAMS,
          message: slugStr.error ?? 'Missing required argument "slug".',
        };
      }

      const yearStr = asOptionalString(rawArgs, "year");
      if (yearStr.error) {
        return {
          ok: false,
          code: JSON_RPC_ERROR.INVALID_PARAMS,
          message: yearStr.error,
        };
      }

      const includeDepartments = asOptionalBoolean(
        rawArgs,
        "includeDepartments",
      );
      if (includeDepartments.error) {
        return {
          ok: false,
          code: JSON_RPC_ERROR.INVALID_PARAMS,
          message: includeDepartments.error,
        };
      }

      const normalizedSlug = normalizeSlugParam(slugStr.value);
      const jurisdiction = getJurisdictionByKey(
        levelParsed.value,
        normalizedSlug,
        yearStr.value ?? null,
      );

      if (!jurisdiction) {
        const availableSlugs = loadAllJurisdictions({
          level: levelParsed.value,
          latestOnly: true,
        }).map((j) =>
          j.level === "municipal" ? `${j.province}--${j.slug}` : j.slug,
        );
        return {
          ok: true,
          result: makeToolResult(
            {
              source: API_SOURCE,
              error: `Jurisdiction "${levelParsed.value}/${slugStr.value}"${yearStr.value ? ` (year ${yearStr.value})` : ""} not found.`,
              availableSlugs,
            },
            true,
          ),
        };
      }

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
        source: API_SOURCE,
        generatedAt: new Date().toISOString(),
        jurisdiction: serializeJurisdictionSummary(jurisdiction),
        availableYears: getAvailableYearsForJurisdiction(jurisdiction),
        revenueStreams: jurisdiction.revenueStreams,
        citations,
        methodology: jurisdiction.methodology ?? null,
      };

      if (includeDepartments.value !== false) {
        payload.departments = jurisdiction.departments;
      }

      return { ok: true, result: makeToolResult(payload) };
    }

    case "compare_jurisdictions": {
      const rawIds = rawArgs.ids;
      let ids: string[] | undefined;
      if (rawIds !== undefined && rawIds !== null) {
        if (
          !Array.isArray(rawIds) ||
          !rawIds.every((item) => typeof item === "string")
        ) {
          return {
            ok: false,
            code: JSON_RPC_ERROR.INVALID_PARAMS,
            message:
              'Argument "ids" must be an array of jurisdiction ID strings.',
          };
        }
        ids = rawIds.map((s) => s.trim()).filter(Boolean);
      }

      const levelStr = asOptionalString(rawArgs, "level");
      if (levelStr.error) {
        return {
          ok: false,
          code: JSON_RPC_ERROR.INVALID_PARAMS,
          message: levelStr.error,
        };
      }
      const levelParsed = parseLevel(levelStr.value);
      if (levelParsed.error) {
        return {
          ok: false,
          code: JSON_RPC_ERROR.INVALID_PARAMS,
          message: levelParsed.error,
        };
      }

      const province = asOptionalString(rawArgs, "province");
      if (province.error) {
        return {
          ok: false,
          code: JSON_RPC_ERROR.INVALID_PARAMS,
          message: province.error,
        };
      }
      const year = asOptionalString(rawArgs, "year");
      if (year.error) {
        return {
          ok: false,
          code: JSON_RPC_ERROR.INVALID_PARAMS,
          message: year.error,
        };
      }
      const latestOnly = asOptionalBoolean(rawArgs, "latestOnly");
      if (latestOnly.error) {
        return {
          ok: false,
          code: JSON_RPC_ERROR.INVALID_PARAMS,
          message: latestOnly.error,
        };
      }

      if ((!ids || ids.length === 0) && !levelParsed.value) {
        return {
          ok: false,
          code: JSON_RPC_ERROR.INVALID_PARAMS,
          message:
            'Provide either "ids" (e.g. ["provincial/ontario/2025", "provincial/alberta/2025"]) or "level" (e.g. "provincial").',
        };
      }

      const comparison = buildComparisonMatrix({
        ids,
        level: levelParsed.value,
        province: province.value,
        year: year.value,
        latestOnly: latestOnly.value,
      });

      if (comparison.matrix.length === 0) {
        return {
          ok: true,
          result: makeToolResult(
            {
              source: API_SOURCE,
              error: "No matching jurisdictions found for comparison.",
              unresolvedIds: comparison.unresolvedIds,
            },
            true,
          ),
        };
      }

      return {
        ok: true,
        result: makeToolResult({
          source: API_SOURCE,
          generatedAt: new Date().toISOString(),
          count: comparison.matrix.length,
          comparedIds: comparison.comparedIds,
          unresolvedIds: comparison.unresolvedIds,
          peerStats: comparison.peerStats,
          matrix: comparison.matrix,
        }),
      };
    }

    case "search_federal_spending": {
      const query = asOptionalString(rawArgs, "query");
      if (query.error) {
        return {
          ok: false,
          code: JSON_RPC_ERROR.INVALID_PARAMS,
          message: query.error,
        };
      }
      const payer = asOptionalString(rawArgs, "payer");
      if (payer.error) {
        return {
          ok: false,
          code: JSON_RPC_ERROR.INVALID_PARAMS,
          message: payer.error,
        };
      }
      const recipient = asOptionalString(rawArgs, "recipient");
      if (recipient.error) {
        return {
          ok: false,
          code: JSON_RPC_ERROR.INVALID_PARAMS,
          message: recipient.error,
        };
      }
      const awardType = asOptionalString(rawArgs, "awardType");
      if (awardType.error) {
        return {
          ok: false,
          code: JSON_RPC_ERROR.INVALID_PARAMS,
          message: awardType.error,
        };
      }
      if (
        awardType.value &&
        awardType.value.toLowerCase() !== "grant" &&
        awardType.value.toLowerCase() !== "contract"
      ) {
        return {
          ok: false,
          code: JSON_RPC_ERROR.INVALID_PARAMS,
          message: `Invalid awardType "${awardType.value}". Expected "grant" or "contract".`,
        };
      }
      const fiscalYear = asOptionalString(rawArgs, "fiscalYear");
      if (fiscalYear.error) {
        return {
          ok: false,
          code: JSON_RPC_ERROR.INVALID_PARAMS,
          message: fiscalYear.error,
        };
      }
      const minAmount = asOptionalNumber(rawArgs, "minAmount", { min: 0 });
      if (minAmount.error) {
        return {
          ok: false,
          code: JSON_RPC_ERROR.INVALID_PARAMS,
          message: minAmount.error,
        };
      }
      const sort = asOptionalString(rawArgs, "sort");
      if (sort.error) {
        return {
          ok: false,
          code: JSON_RPC_ERROR.INVALID_PARAMS,
          message: sort.error,
        };
      }
      const sortCheck = resolveFederalSortBy(sort.value);
      if (sortCheck.error) {
        return {
          ok: false,
          code: JSON_RPC_ERROR.INVALID_PARAMS,
          message: sortCheck.error,
        };
      }
      const limit = asOptionalNumber(rawArgs, "limit", {
        min: 1,
        max: 100,
        integer: true,
      });
      if (limit.error) {
        return {
          ok: false,
          code: JSON_RPC_ERROR.INVALID_PARAMS,
          message: limit.error,
        };
      }

      try {
        const result = await executeFederalSearch({
          q: query.value,
          payers: payer.value ? [payer.value] : undefined,
          recipients: recipient.value ? [recipient.value] : undefined,
          awardType: awardType.value?.toLowerCase(),
          fiscalYear: fiscalYear.value,
          minAmount: minAmount.value,
          sort: sort.value,
          page: 1,
          perPage: limit.value ?? 20,
        });

        return {
          ok: true,
          result: makeToolResult({
            source: API_SOURCE,
            generatedAt: new Date().toISOString(),
            count: result.records.length,
            found: result.found,
            searchTimeMs: result.searchTimeMs,
            query: result.query,
            records: result.records,
            facets: result.facets,
          }),
        };
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : "Federal spending search failed.";
        return {
          ok: true,
          result: makeToolResult({ source: API_SOURCE, error: message }, true),
        };
      }
    }

    case "find_spending_anomalies": {
      const levelStr = asOptionalString(rawArgs, "level");
      if (levelStr.error) {
        return {
          ok: false,
          code: JSON_RPC_ERROR.INVALID_PARAMS,
          message: levelStr.error,
        };
      }
      const levelParsed = parseLevel(levelStr.value);
      if (levelParsed.error) {
        return {
          ok: false,
          code: JSON_RPC_ERROR.INVALID_PARAMS,
          message: levelParsed.error,
        };
      }

      const severityStr = asOptionalString(rawArgs, "severity");
      if (severityStr.error) {
        return {
          ok: false,
          code: JSON_RPC_ERROR.INVALID_PARAMS,
          message: severityStr.error,
        };
      }
      const severityParsed = parseSeverity(severityStr.value);
      if (severityParsed.error) {
        return {
          ok: false,
          code: JSON_RPC_ERROR.INVALID_PARAMS,
          message: severityParsed.error,
        };
      }

      const categoryStr = asOptionalString(rawArgs, "category");
      if (categoryStr.error) {
        return {
          ok: false,
          code: JSON_RPC_ERROR.INVALID_PARAMS,
          message: categoryStr.error,
        };
      }
      const categoryParsed = parseAnomalyCategory(categoryStr.value);
      if (categoryParsed.error) {
        return {
          ok: false,
          code: JSON_RPC_ERROR.INVALID_PARAMS,
          message: categoryParsed.error,
        };
      }

      const includeGranular = asOptionalBoolean(rawArgs, "includeGranular");
      if (includeGranular.error) {
        return {
          ok: false,
          code: JSON_RPC_ERROR.INVALID_PARAMS,
          message: includeGranular.error,
        };
      }

      const limit = asOptionalNumber(rawArgs, "limit", {
        min: 1,
        max: 100,
        integer: true,
      });
      if (limit.error) {
        return {
          ok: false,
          code: JSON_RPC_ERROR.INVALID_PARAMS,
          message: limit.error,
        };
      }

      try {
        const { brief } = await queryAnomalies({
          level: levelParsed.value,
          severity: severityParsed.value,
          category: categoryParsed.value,
          includeGranular: includeGranular.value ?? false,
          limit: limit.value ?? 25,
        });

        return {
          ok: true,
          result: makeToolResult({
            source: API_SOURCE,
            generatedAt: brief.generatedAt,
            count: brief.leads.length,
            totalLeads: brief.totalLeads,
            macroLeadsCount: brief.macroLeadsCount,
            granularLeadsCount: brief.granularLeadsCount,
            jurisdictionsAnalyzed: brief.jurisdictionsAnalyzed,
            leads: brief.leads,
          }),
        };
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : "Failed to detect spending anomalies.";
        return {
          ok: true,
          result: makeToolResult({ source: API_SOURCE, error: message }, true),
        };
      }
    }

    case "audit_budget_data": {
      const strict = asOptionalBoolean(rawArgs, "strict");
      if (strict.error) {
        return {
          ok: false,
          code: JSON_RPC_ERROR.INVALID_PARAMS,
          message: strict.error,
        };
      }
      const levelStr = asOptionalString(rawArgs, "level");
      if (levelStr.error) {
        return {
          ok: false,
          code: JSON_RPC_ERROR.INVALID_PARAMS,
          message: levelStr.error,
        };
      }
      if (
        levelStr.value &&
        levelStr.value.toLowerCase() !== "provincial" &&
        levelStr.value.toLowerCase() !== "municipal"
      ) {
        return {
          ok: false,
          code: JSON_RPC_ERROR.INVALID_PARAMS,
          message: `Invalid level "${levelStr.value}" for audit_budget_data. Expected "provincial" or "municipal".`,
        };
      }

      const strictMode = strict.value ?? false;
      const allJurisdictions = new Map(
        loadAllJurisdictions().map((j) => [j.id, j]),
      );

      let reports = validateAllJurisdictions({ strict: strictMode });
      if (levelStr.value) {
        const prefix = `${levelStr.value.toLowerCase()}/`;
        reports = reports.filter((r) => r.id.startsWith(prefix));
      }

      const enrichedReports = reports.map((report) => {
        const j = allJurisdictions.get(report.id);
        return {
          ...report,
          sourceUrl: j?.sourceUrl ?? null,
          webUrl: j ? toFullWebUrl(j.webPath) : null,
        };
      });

      const passedCount = enrichedReports.filter((r) => r.ok).length;
      const failedCount = enrichedReports.length - passedCount;
      const totalErrors = enrichedReports.reduce(
        (acc, r) => acc + r.errorCount,
        0,
      );
      const totalWarnings = enrichedReports.reduce(
        (acc, r) => acc + r.warningCount,
        0,
      );

      return {
        ok: true,
        result: makeToolResult({
          source: API_SOURCE,
          generatedAt: new Date().toISOString(),
          strict: strictMode,
          totalChecked: enrichedReports.length,
          passedCount,
          failedCount,
          totalErrors,
          totalWarnings,
          reports: enrichedReports,
        }),
      };
    }

    default:
      return {
        ok: false,
        code: JSON_RPC_ERROR.INVALID_PARAMS,
        message: `Unknown tool "${name}". Available tools: ${MCP_TOOLS.map((t) => t.name).join(", ")}.`,
      };
  }
}

function readMcpResource(uri: string):
  | {
      ok: true;
      contents: Array<{ uri: string; mimeType: string; text: string }>;
    }
  | {
      ok: false;
      code: number;
      message: string;
    } {
  switch (uri) {
    case "canadaspends://jurisdictions": {
      const items = loadAllJurisdictions().map(serializeJurisdictionSummary);
      return {
        ok: true,
        contents: [
          {
            uri,
            mimeType: "application/json",
            text: JSON.stringify(
              {
                source: API_SOURCE,
                generatedAt: new Date().toISOString(),
                count: items.length,
                jurisdictions: items,
              },
              null,
              2,
            ),
          },
        ],
      };
    }
    case "canadaspends://openapi": {
      return {
        ok: true,
        contents: [
          {
            uri,
            mimeType: "application/json",
            text: JSON.stringify(buildOpenApiSpec(BASE_URL), null, 2),
          },
        ],
      };
    }
    case "canadaspends://llms": {
      return {
        ok: true,
        contents: [
          {
            uri,
            mimeType: "text/plain",
            text: buildLlmsTxt(BASE_URL),
          },
        ],
      };
    }
    default:
      return {
        ok: false,
        code: JSON_RPC_ERROR.RESOURCE_NOT_FOUND,
        message: `Resource not found: "${uri}". Available resources: ${MCP_RESOURCES.map((r) => r.uri).join(", ")}.`,
      };
  }
}

export async function handleMcpRequest(
  rawRequest: unknown,
): Promise<JsonRpcResponse | null> {
  if (!isPlainObject(rawRequest)) {
    return makeError(
      null,
      JSON_RPC_ERROR.INVALID_REQUEST,
      "Invalid JSON-RPC 2.0 request: expected a JSON object.",
    );
  }

  const hasId = Object.prototype.hasOwnProperty.call(rawRequest, "id");
  const rawId = rawRequest.id;
  const id: JsonRpcId =
    typeof rawId === "string" || typeof rawId === "number" || rawId === null
      ? rawId
      : null;

  if (rawRequest.jsonrpc !== "2.0" || typeof rawRequest.method !== "string") {
    return makeError(
      id,
      JSON_RPC_ERROR.INVALID_REQUEST,
      'Invalid JSON-RPC 2.0 request: expected jsonrpc="2.0" and string "method".',
    );
  }

  const method = rawRequest.method;
  const params = rawRequest.params;

  if (params !== undefined && !isPlainObject(params)) {
    return makeError(
      id,
      JSON_RPC_ERROR.INVALID_PARAMS,
      'Invalid JSON-RPC "params": expected an object when provided.',
    );
  }

  // Notifications without an id produce no JSON-RPC response
  if (
    method === "notifications/initialized" ||
    method.startsWith("notifications/")
  ) {
    if (!hasId) {
      return null;
    }
    return makeResult(id, {});
  }

  switch (method) {
    case "initialize": {
      const requestedVersion =
        typeof params?.protocolVersion === "string"
          ? params.protocolVersion
          : undefined;
      const protocolVersion =
        requestedVersion &&
        (SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(
          requestedVersion,
        )
          ? requestedVersion
          : DEFAULT_PROTOCOL_VERSION;

      return makeResult(id, {
        protocolVersion,
        capabilities: {
          tools: { listChanged: false },
          resources: { subscribe: false, listChanged: false },
        },
        serverInfo: MCP_SERVER_INFO,
        instructions: MCP_SERVER_INSTRUCTIONS,
      });
    }

    case "ping": {
      return makeResult(id, {});
    }

    case "tools/list": {
      return makeResult(id, {
        tools: MCP_TOOLS,
      });
    }

    case "tools/call": {
      const toolName = params?.name;
      if (typeof toolName !== "string" || !toolName.trim()) {
        return makeError(
          id,
          JSON_RPC_ERROR.INVALID_PARAMS,
          'Missing required string parameter "name" for tools/call.',
        );
      }
      const rawArgs = params?.arguments;
      if (rawArgs !== undefined && !isPlainObject(rawArgs)) {
        return makeError(
          id,
          JSON_RPC_ERROR.INVALID_PARAMS,
          'Parameter "arguments" for tools/call must be an object.',
        );
      }

      const outcome = await executeToolCall(toolName.trim(), rawArgs ?? {});
      if (!outcome.ok) {
        return makeError(id, outcome.code, outcome.message);
      }
      return makeResult(id, outcome.result);
    }

    case "resources/list": {
      return makeResult(id, {
        resources: MCP_RESOURCES,
      });
    }

    case "resources/read": {
      const uri = params?.uri;
      if (typeof uri !== "string" || !uri.trim()) {
        return makeError(
          id,
          JSON_RPC_ERROR.INVALID_PARAMS,
          'Missing required string parameter "uri" for resources/read.',
        );
      }
      const outcome = readMcpResource(uri.trim());
      if (!outcome.ok) {
        return makeError(id, outcome.code, outcome.message);
      }
      return makeResult(id, {
        contents: outcome.contents,
      });
    }

    default:
      return makeError(
        id,
        JSON_RPC_ERROR.METHOD_NOT_FOUND,
        `Method not found: "${method}".`,
      );
  }
}

export async function handleMcpPayload(
  payload: unknown,
): Promise<JsonRpcResponse | JsonRpcResponse[] | null> {
  if (Array.isArray(payload)) {
    if (payload.length === 0) {
      return makeError(
        null,
        JSON_RPC_ERROR.INVALID_REQUEST,
        "Invalid JSON-RPC batch: batch array must not be empty.",
      );
    }
    const responses: JsonRpcResponse[] = [];
    for (const item of payload) {
      const res = await handleMcpRequest(item);
      if (res !== null) {
        responses.push(res);
      }
    }
    return responses.length > 0 ? responses : null;
  }

  return handleMcpRequest(payload);
}

export function getMcpDiscoveryMetadata(
  baseUrl = BASE_URL,
): Record<string, unknown> {
  const cleanBase = baseUrl.replace(/\/+$/, "");
  return {
    source: API_SOURCE,
    serverInfo: MCP_SERVER_INFO,
    protocolVersions: [...SUPPORTED_PROTOCOL_VERSIONS],
    defaultProtocolVersion: DEFAULT_PROTOCOL_VERSION,
    transport: {
      type: "streamable-http",
      endpoint: `${cleanBase}/api/mcp`,
      stdioCommand: "npx tsx scripts/mcp-server.ts",
    },
    capabilities: {
      tools: { listChanged: false },
      resources: { subscribe: false, listChanged: false },
    },
    tools: MCP_TOOLS.map((t) => ({
      name: t.name,
      title: t.title,
      description: t.description,
    })),
    resources: MCP_RESOURCES,
    openapiUrl: `${cleanBase}/api/v1/openapi.json`,
    llmsTxtUrl: `${cleanBase}/llms.txt`,
  };
}
