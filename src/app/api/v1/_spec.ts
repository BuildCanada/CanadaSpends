import { loadAllJurisdictions } from "@/lib/budgets/loader";
import { BASE_URL } from "@/lib/constants";
import {
  VALID_ANOMALY_CATEGORIES,
  VALID_LEVELS,
  VALID_SEVERITIES,
} from "./_shared";

export function buildOpenApiSpec(baseUrl = BASE_URL): Record<string, unknown> {
  const cleanBase = baseUrl.replace(/\/+$/, "");

  return {
    openapi: "3.1.0",
    info: {
      title: "Canada Spends Public Data API",
      version: "1.0.0",
      summary:
        "Machine-readable Canadian federal, provincial, and municipal public-accounts budgets, peer comparisons, 2.5M+ federal grant & contract search, spending anomaly leads, and MCP endpoint.",
      description:
        "Public read-only REST API and Model Context Protocol (MCP) server for Canada Spends. Every endpoint supports CORS (`Access-Control-Allow-Origin: *`), HTTP caching, primary government source citations, and CSV downloads (`?format=csv`) for journalists, researchers, and AI agents.",
      contact: {
        name: "Canada Spends / Build Canada",
        url: cleanBase,
      },
      license: {
        name: "Open Government & Public Data Attribution",
        url: `${cleanBase}/llms.txt`,
      },
    },
    externalDocs: {
      description:
        "AI-readable dataset directory and citation guidelines (llms.txt)",
      url: `${cleanBase}/llms.txt`,
    },
    servers: [
      {
        url: cleanBase,
        description: "Canada Spends Production",
      },
    ],
    tags: [
      {
        name: "Jurisdictions",
        description:
          "Normalized federal, provincial, and municipal Public Accounts budgets and Sankey breakdowns.",
      },
      {
        name: "Comparison",
        description:
          "Side-by-side multi-jurisdiction fiscal comparison matrix with peer averages and medians.",
      },
      {
        name: "Federal Search",
        description:
          "Search 2.5M+ granular federal grants, contributions, and proactive disclosure contracts.",
      },
      {
        name: "Anomalies",
        description:
          "Deterministic, source-cited spending anomalies and journalist story leads.",
      },
      {
        name: "MCP",
        description:
          "Model Context Protocol (JSON-RPC 2.0 Streamable HTTP) endpoint for AI agents and BuildCanada/executor.",
      },
      {
        name: "Discovery",
        description: "OpenAPI 3.1.0 schema and llms.txt discovery documents.",
      },
    ],
    paths: {
      "/api/v1/jurisdictions": {
        get: {
          operationId: "listJurisdictions",
          summary: "List normalized Canadian government budgets",
          description:
            "Returns normalized federal, provincial, and municipal budget summaries with revenue, spending, surplus/deficit, per-capita figures, debt-interest share, population, primary source URLs, and Canada Spends web paths.",
          tags: ["Jurisdictions"],
          parameters: [
            {
              name: "level",
              in: "query",
              description: "Filter by government level.",
              schema: { type: "string", enum: [...VALID_LEVELS] },
            },
            {
              name: "province",
              in: "query",
              description:
                "Filter by province slug (e.g. `ontario`, `alberta`, `british-columbia`, or `canada` for federal).",
              schema: { type: "string" },
            },
            {
              name: "year",
              in: "query",
              description:
                "Filter by 4-digit folder year key (e.g. `2025`, `2024`).",
              schema: { type: "string", pattern: "^\\d{4}$" },
            },
            {
              name: "latest",
              in: "query",
              description:
                "When `true`, return only the latest fiscal year per jurisdiction.",
              schema: { type: "boolean", default: false },
            },
            {
              name: "format",
              in: "query",
              description: "Output format (`json` or `csv`).",
              schema: {
                type: "string",
                enum: ["json", "csv"],
                default: "json",
              },
            },
          ],
          responses: {
            "200": {
              description: "Normalized jurisdiction list in JSON or CSV.",
              content: {
                "application/json": {
                  schema: {
                    $ref: "#/components/schemas/JurisdictionsListResponse",
                  },
                },
                "text/csv": {
                  schema: { type: "string" },
                },
              },
            },
            "400": {
              description: "Invalid query parameter.",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/ErrorResponse" },
                },
              },
            },
          },
        },
      },
      "/api/v1/jurisdictions/{level}/{slug}": {
        get: {
          operationId: "getJurisdictionBudget",
          summary: "Get full budget breakdown for one jurisdiction",
          description:
            "Returns complete normalized budget metrics, top spending departments, revenue streams, official citations, available years, and optional raw Sankey tree. For municipalities, `slug` supports both `toronto` and `ontario--toronto`.",
          tags: ["Jurisdictions"],
          parameters: [
            {
              name: "level",
              in: "path",
              required: true,
              description: "Government level.",
              schema: { type: "string", enum: [...VALID_LEVELS] },
            },
            {
              name: "slug",
              in: "path",
              required: true,
              description:
                "Jurisdiction slug (`canada`, `ontario`, `toronto`, or `ontario--toronto` for province-qualified municipal lookup).",
              schema: { type: "string" },
            },
            {
              name: "year",
              in: "query",
              description:
                "Optional fiscal year key (e.g. `2025`, `2024`) or label (e.g. `2024-25`). Defaults to latest available.",
              schema: { type: "string" },
            },
            {
              name: "includeSankey",
              in: "query",
              description:
                "When `true`, include the raw `sankey` spending/revenue hierarchy.",
              schema: { type: "boolean", default: false },
            },
            {
              name: "format",
              in: "query",
              description: "Output format (`json` or `csv`).",
              schema: {
                type: "string",
                enum: ["json", "csv"],
                default: "json",
              },
            },
          ],
          responses: {
            "200": {
              description: "Jurisdiction budget detail in JSON or CSV.",
              content: {
                "application/json": {
                  schema: {
                    $ref: "#/components/schemas/JurisdictionDetailResponse",
                  },
                },
                "text/csv": {
                  schema: { type: "string" },
                },
              },
            },
            "400": {
              description: "Invalid parameter.",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/ErrorResponse" },
                },
              },
            },
            "404": {
              description: "Jurisdiction or requested fiscal year not found.",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/ErrorResponse" },
                },
              },
            },
          },
        },
      },
      "/api/v1/compare": {
        get: {
          operationId: "compareJurisdictions",
          summary: "Side-by-side fiscal comparison matrix",
          description:
            "Compare multiple jurisdictions by explicit comma-separated `ids` (e.g. `provincial/ontario/2025,provincial/alberta/2025`) or by peer group (`level` + optional `year`). Computes per-capita spending, revenue, surplus/deficit, debt-interest share, property tax per capita, and peer averages/medians.",
          tags: ["Comparison"],
          parameters: [
            {
              name: "ids",
              in: "query",
              description:
                "Comma-separated jurisdiction IDs (e.g. `provincial/ontario/2025,provincial/alberta/2025` or `municipal/ontario/toronto/2024,municipal/british-columbia/vancouver/2024`).",
              schema: { type: "string" },
            },
            {
              name: "level",
              in: "query",
              description:
                "Peer group government level to compare when `ids` is omitted.",
              schema: { type: "string", enum: [...VALID_LEVELS] },
            },
            {
              name: "province",
              in: "query",
              description:
                "Optional province filter when comparing by `level`.",
              schema: { type: "string" },
            },
            {
              name: "year",
              in: "query",
              description:
                "Optional 4-digit year filter when comparing by `level`.",
              schema: { type: "string" },
            },
            {
              name: "latest",
              in: "query",
              description:
                "When comparing by `level` without `year`, defaults to `true` (latest year per jurisdiction).",
              schema: { type: "boolean" },
            },
            {
              name: "format",
              in: "query",
              description: "Output format (`json` or `csv`).",
              schema: {
                type: "string",
                enum: ["json", "csv"],
                default: "json",
              },
            },
          ],
          responses: {
            "200": {
              description:
                "Comparison matrix and peer statistics in JSON or CSV.",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/ComparisonResponse" },
                },
                "text/csv": {
                  schema: { type: "string" },
                },
              },
            },
            "400": {
              description: "Missing or invalid comparison parameters.",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/ErrorResponse" },
                },
              },
            },
          },
        },
      },
      "/api/v1/search": {
        get: {
          operationId: "searchFederalSpending",
          summary: "Search 2.5M+ federal grant and contract records",
          description:
            "Queries the live Typesense index of federal grants, contributions, and proactive-disclosure contracts with department, recipient, award type, fiscal year, and minimum amount filters, plus facet counts and CSV download.",
          tags: ["Federal Search"],
          parameters: [
            {
              name: "q",
              in: "query",
              description:
                "Full-text search query across recipient, program, and description (defaults to `*`).",
              schema: { type: "string", default: "*" },
            },
            {
              name: "payer",
              in: "query",
              description:
                "Federal department or agency name (repeatable parameter).",
              schema: { type: "string" },
            },
            {
              name: "recipient",
              in: "query",
              description:
                "Vendor or grant recipient name (supports partial match; repeatable).",
              schema: { type: "string" },
            },
            {
              name: "award_type",
              in: "query",
              description: "Award classification (`grant` or `contract`).",
              schema: { type: "string", enum: ["grant", "contract"] },
            },
            {
              name: "fiscal_year",
              in: "query",
              description:
                "Federal fiscal year (e.g. `2023-2024` or `2023-24`).",
              schema: { type: "string" },
            },
            {
              name: "min_amount",
              in: "query",
              description: "Minimum award amount in CAD dollars.",
              schema: { type: "number", minimum: 0 },
            },
            {
              name: "max_amount",
              in: "query",
              description: "Maximum award amount in CAD dollars.",
              schema: { type: "number", minimum: 0 },
            },
            {
              name: "province",
              in: "query",
              description: "Filter by recipient province.",
              schema: { type: "string" },
            },
            {
              name: "country",
              in: "query",
              description: "Filter by recipient country.",
              schema: { type: "string" },
            },
            {
              name: "sort",
              in: "query",
              description:
                "Sort order (`relevance`, `amount_desc`, `amount_asc`).",
              schema: {
                type: "string",
                enum: ["relevance", "amount_desc", "amount_asc"],
                default: "relevance",
              },
            },
            {
              name: "page",
              in: "query",
              description: "1-indexed page number.",
              schema: { type: "integer", minimum: 1, default: 1 },
            },
            {
              name: "per_page",
              in: "query",
              description: "Results per page (1–100).",
              schema: {
                type: "integer",
                minimum: 1,
                maximum: 100,
                default: 20,
              },
            },
            {
              name: "format",
              in: "query",
              description: "Output format (`json` or `csv`).",
              schema: {
                type: "string",
                enum: ["json", "csv"],
                default: "json",
              },
            },
          ],
          responses: {
            "200": {
              description:
                "Matching federal spending records and facets in JSON or CSV.",
              content: {
                "application/json": {
                  schema: {
                    $ref: "#/components/schemas/FederalSearchResponse",
                  },
                },
                "text/csv": {
                  schema: { type: "string" },
                },
              },
            },
            "400": {
              description: "Invalid search filter or pagination parameter.",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/ErrorResponse" },
                },
              },
            },
            "502": {
              description: "Upstream Typesense search error.",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/ErrorResponse" },
                },
              },
            },
          },
        },
      },
      "/api/v1/anomalies": {
        get: {
          operationId: "findSpendingAnomalies",
          summary: "Get source-cited spending anomalies and content briefs",
          description:
            "Detects statistically notable year-over-year spending surges, per-capita peer outliers, debt-service burdens, deficit pressures, and optional granular federal award outliers, complete with primary-source citations and story caveats.",
          tags: ["Anomalies"],
          parameters: [
            {
              name: "level",
              in: "query",
              description: "Filter anomalies by government level.",
              schema: { type: "string", enum: [...VALID_LEVELS] },
            },
            {
              name: "severity",
              in: "query",
              description: "Filter anomalies by severity.",
              schema: { type: "string", enum: [...VALID_SEVERITIES] },
            },
            {
              name: "category",
              in: "query",
              description: "Filter anomalies by anomaly category.",
              schema: { type: "string", enum: [...VALID_ANOMALY_CATEGORIES] },
            },
            {
              name: "includeGranular",
              in: "query",
              description:
                "When `true`, also inspect live federal Typesense awards for large-award and vendor-concentration leads.",
              schema: { type: "boolean", default: false },
            },
            {
              name: "limit",
              in: "query",
              description: "Maximum number of anomaly leads to return (1–100).",
              schema: {
                type: "integer",
                minimum: 1,
                maximum: 100,
                default: 25,
              },
            },
            {
              name: "format",
              in: "query",
              description: "Output format (`json`, `csv`, or `markdown`).",
              schema: {
                type: "string",
                enum: ["json", "csv", "markdown"],
                default: "json",
              },
            },
          ],
          responses: {
            "200": {
              description:
                "Ranked spending anomalies in JSON, CSV, or Markdown brief.",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/AnomaliesResponse" },
                },
                "text/csv": {
                  schema: { type: "string" },
                },
                "text/markdown": {
                  schema: { type: "string" },
                },
              },
            },
            "400": {
              description: "Invalid query parameter.",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/ErrorResponse" },
                },
              },
            },
          },
        },
      },
      "/api/v1/openapi.json": {
        get: {
          operationId: "getOpenApiSpec",
          summary: "OpenAPI 3.1.0 specification",
          description:
            "Returns this complete OpenAPI 3.1.0 specification documenting all public REST endpoints and the MCP endpoint.",
          tags: ["Discovery"],
          responses: {
            "200": {
              description: "OpenAPI 3.1.0 JSON document.",
              content: {
                "application/json": {
                  schema: { type: "object" },
                },
              },
            },
          },
        },
      },
      "/api/mcp": {
        get: {
          operationId: "getMcpServerInfo",
          summary: "MCP server discovery metadata",
          description:
            "Returns Model Context Protocol server capabilities, supported protocol versions (`2025-03-26`, `2024-11-05`), tool definitions, and resource URIs.",
          tags: ["MCP"],
          responses: {
            "200": {
              description: "MCP server discovery metadata.",
              content: {
                "application/json": {
                  schema: { type: "object" },
                },
              },
            },
          },
        },
        post: {
          operationId: "invokeMcpJsonRpc",
          summary: "MCP JSON-RPC 2.0 Streamable HTTP endpoint",
          description:
            "Handles MCP JSON-RPC 2.0 requests and batches (`initialize`, `notifications/initialized`, `ping`, `tools/list`, `tools/call`, `resources/list`, `resources/read`). Exposes 6 tools (`list_jurisdictions`, `get_jurisdiction_budget`, `compare_jurisdictions`, `search_federal_spending`, `find_spending_anomalies`, `audit_budget_data`) and 3 resources (`canadaspends://jurisdictions`, `canadaspends://openapi`, `canadaspends://llms`).",
          tags: ["MCP"],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  oneOf: [
                    { $ref: "#/components/schemas/JsonRpcRequest" },
                    {
                      type: "array",
                      items: { $ref: "#/components/schemas/JsonRpcRequest" },
                    },
                  ],
                },
              },
            },
          },
          responses: {
            "200": {
              description: "JSON-RPC 2.0 response or batch response.",
              content: {
                "application/json": {
                  schema: {
                    oneOf: [
                      { $ref: "#/components/schemas/JsonRpcResponse" },
                      {
                        type: "array",
                        items: { $ref: "#/components/schemas/JsonRpcResponse" },
                      },
                    ],
                  },
                },
              },
            },
            "202": {
              description: "Accepted JSON-RPC notification (no response body).",
            },
            "400": {
              description: "JSON parse error (-32700).",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/JsonRpcResponse" },
                },
              },
            },
          },
        },
      },
      "/llms.txt": {
        get: {
          operationId: "getLlmsTxt",
          summary: "AI-readable site and dataset guide (llmstxt.org)",
          description:
            "Plain-text llmstxt.org directory of Canada Spends datasets, REST endpoints, OpenAPI URL, MCP server tools, live jurisdiction coverage, and citation guidelines.",
          tags: ["Discovery"],
          responses: {
            "200": {
              description: "Plain-text llms.txt document.",
              content: {
                "text/plain": {
                  schema: { type: "string" },
                },
              },
            },
          },
        },
      },
    },
    components: {
      schemas: {
        SourceRef: {
          type: "object",
          required: ["label", "url"],
          properties: {
            label: { type: "string" },
            url: { type: "string", format: "uri" },
            scope: { type: "string" },
          },
        },
        CategoryNode: {
          type: "object",
          required: ["name", "slug", "amountBillions", "shareOfTotalPct"],
          properties: {
            name: { type: "string" },
            slug: { type: "string" },
            amountBillions: { type: "number" },
            shareOfTotalPct: { type: "number" },
            children: {
              type: "array",
              items: { $ref: "#/components/schemas/CategoryNode" },
            },
          },
        },
        JurisdictionSummary: {
          type: "object",
          required: [
            "id",
            "level",
            "province",
            "slug",
            "name",
            "year",
            "financialYear",
            "revenueBillions",
            "spendingBillions",
            "surplusDeficitBillions",
            "sourceUrl",
            "webPath",
            "webUrl",
          ],
          properties: {
            id: { type: "string", example: "provincial/ontario/2025" },
            level: { type: "string", enum: [...VALID_LEVELS] },
            province: { type: "string" },
            slug: { type: "string" },
            name: { type: "string" },
            year: { type: "string" },
            financialYear: { type: "string" },
            revenueBillions: { type: "number" },
            spendingBillions: { type: "number" },
            summarySpendingBillions: { type: "number" },
            surplusDeficitBillions: { type: "number" },
            perCapitaSpendingCad: { type: ["number", "null"] },
            perCapitaRevenueCad: { type: ["number", "null"] },
            debtInterestBillions: { type: ["number", "null"] },
            debtInterestShareOfRevenuePct: { type: ["number", "null"] },
            netDebtBillions: { type: ["number", "null"] },
            totalDebtBillions: { type: ["number", "null"] },
            netDebtPerCapitaCad: { type: ["number", "null"] },
            propertyTaxRevenueBillions: { type: ["number", "null"] },
            propertyTaxPerCapitaCad: { type: ["number", "null"] },
            population: { type: ["integer", "null"] },
            populationSource: {
              type: ["string", "null"],
              enum: ["summary", "statcan_2024", null],
            },
            totalEmployees: { type: ["number", "null"] },
            departmentCount: { type: "integer" },
            sourceUrl: { type: "string" },
            sources: {
              type: "array",
              items: { $ref: "#/components/schemas/SourceRef" },
            },
            webPath: { type: "string" },
            webUrl: { type: "string", format: "uri" },
          },
        },
        JurisdictionsListResponse: {
          type: "object",
          required: ["source", "generatedAt", "count", "jurisdictions"],
          properties: {
            source: { type: "string" },
            generatedAt: { type: "string", format: "date-time" },
            count: { type: "integer" },
            filters: { type: "object" },
            jurisdictions: {
              type: "array",
              items: { $ref: "#/components/schemas/JurisdictionSummary" },
            },
          },
        },
        JurisdictionDetailResponse: {
          type: "object",
          required: [
            "source",
            "generatedAt",
            "count",
            "jurisdiction",
            "departments",
            "revenueStreams",
            "citations",
          ],
          properties: {
            source: { type: "string" },
            generatedAt: { type: "string", format: "date-time" },
            count: { type: "integer" },
            jurisdiction: { $ref: "#/components/schemas/JurisdictionSummary" },
            availableYears: { type: "array", items: { type: "string" } },
            departments: {
              type: "array",
              items: { $ref: "#/components/schemas/CategoryNode" },
            },
            revenueStreams: {
              type: "array",
              items: { $ref: "#/components/schemas/CategoryNode" },
            },
            citations: {
              type: "array",
              items: { $ref: "#/components/schemas/SourceRef" },
            },
            methodology: { type: ["string", "null"] },
            sankey: { type: ["object", "null"] },
          },
        },
        PeerMetricStats: {
          type: "object",
          properties: {
            count: { type: "integer" },
            average: { type: "number" },
            median: { type: "number" },
            min: { type: "number" },
            max: { type: "number" },
            minJurisdictionId: { type: "string" },
            maxJurisdictionId: { type: "string" },
          },
        },
        ComparisonResponse: {
          type: "object",
          required: [
            "source",
            "generatedAt",
            "count",
            "comparedIds",
            "peerStats",
            "matrix",
          ],
          properties: {
            source: { type: "string" },
            generatedAt: { type: "string", format: "date-time" },
            count: { type: "integer" },
            comparedIds: { type: "array", items: { type: "string" } },
            unresolvedIds: { type: "array", items: { type: "string" } },
            peerStats: {
              type: "object",
              additionalProperties: {
                oneOf: [
                  { $ref: "#/components/schemas/PeerMetricStats" },
                  { type: "null" },
                ],
              },
            },
            matrix: {
              type: "array",
              items: { type: "object" },
            },
          },
        },
        FederalSpendingRecord: {
          type: "object",
          required: [
            "id",
            "recipient",
            "payer",
            "program",
            "amount",
            "awardType",
            "fiscalYear",
          ],
          properties: {
            id: { type: "string" },
            key: { type: ["string", "null"] },
            recipient: { type: "string" },
            recipientType: { type: ["string", "null"] },
            payer: { type: "string" },
            program: { type: "string" },
            description: { type: "string" },
            amount: { type: "number" },
            awardType: { type: "string" },
            fiscalYear: { type: "string" },
            province: { type: ["string", "null"] },
            city: { type: ["string", "null"] },
            country: { type: ["string", "null"] },
            type: { type: "string" },
            isAggregated: { type: "boolean" },
            timestamp: { type: ["string", "null"] },
            sourceUrl: { type: ["string", "null"] },
            webUrl: { type: ["string", "null"] },
          },
        },
        FederalSearchResponse: {
          type: "object",
          required: [
            "source",
            "generatedAt",
            "count",
            "found",
            "records",
            "facets",
          ],
          properties: {
            source: { type: "string" },
            generatedAt: { type: "string", format: "date-time" },
            count: { type: "integer" },
            found: { type: "integer" },
            totalPages: { type: "integer" },
            searchTimeMs: { type: "number" },
            query: { type: "object" },
            records: {
              type: "array",
              items: { $ref: "#/components/schemas/FederalSpendingRecord" },
            },
            facets: { type: "object" },
          },
        },
        SpendingAnomaly: {
          type: "object",
          required: [
            "id",
            "category",
            "severity",
            "score",
            "level",
            "jurisdictionId",
            "jurisdictionName",
            "financialYear",
            "headline",
            "summary",
            "metricValue",
            "metricFormatted",
            "contentAngle",
            "caveat",
            "citations",
            "webPath",
          ],
          properties: {
            id: { type: "string" },
            category: { type: "string", enum: [...VALID_ANOMALY_CATEGORIES] },
            severity: { type: "string", enum: [...VALID_SEVERITIES] },
            score: { type: "number" },
            level: { type: "string", enum: [...VALID_LEVELS] },
            jurisdictionId: { type: "string" },
            jurisdictionName: { type: "string" },
            financialYear: { type: "string" },
            headline: { type: "string" },
            summary: { type: "string" },
            metricValue: { type: "number" },
            metricFormatted: { type: "string" },
            baselineValue: { type: "number" },
            baselineFormatted: { type: "string" },
            deltaPct: { type: "number" },
            contentAngle: { type: "string" },
            caveat: { type: "string" },
            citations: {
              type: "array",
              items: { $ref: "#/components/schemas/SourceRef" },
            },
            webPath: { type: "string" },
          },
        },
        AnomaliesResponse: {
          type: "object",
          required: [
            "source",
            "generatedAt",
            "count",
            "totalLeads",
            "macroLeadsCount",
            "granularLeadsCount",
            "jurisdictionsAnalyzed",
            "leads",
          ],
          properties: {
            source: { type: "string" },
            generatedAt: { type: "string", format: "date-time" },
            count: { type: "integer" },
            totalLeads: { type: "integer" },
            macroLeadsCount: { type: "integer" },
            granularLeadsCount: { type: "integer" },
            jurisdictionsAnalyzed: { type: "integer" },
            filters: { type: "object" },
            leads: {
              type: "array",
              items: { $ref: "#/components/schemas/SpendingAnomaly" },
            },
          },
        },
        JsonRpcRequest: {
          type: "object",
          required: ["jsonrpc", "method"],
          properties: {
            jsonrpc: { type: "string", const: "2.0" },
            id: {
              oneOf: [{ type: "string" }, { type: "number" }, { type: "null" }],
            },
            method: { type: "string" },
            params: { type: "object" },
          },
        },
        JsonRpcResponse: {
          type: "object",
          required: ["jsonrpc", "id"],
          properties: {
            jsonrpc: { type: "string", const: "2.0" },
            id: {
              oneOf: [{ type: "string" }, { type: "number" }, { type: "null" }],
            },
            result: { type: "object" },
            error: {
              type: "object",
              required: ["code", "message"],
              properties: {
                code: { type: "integer" },
                message: { type: "string" },
                data: {},
              },
            },
          },
        },
        ErrorResponse: {
          type: "object",
          required: ["source", "generatedAt", "error"],
          properties: {
            source: { type: "string" },
            generatedAt: { type: "string", format: "date-time" },
            error: { type: "string" },
            details: { type: "object" },
          },
        },
      },
    },
  };
}

export function buildLlmsTxt(baseUrl = BASE_URL): string {
  const cleanBase = baseUrl.replace(/\/+$/, "");
  const all = loadAllJurisdictions();
  const latest = loadAllJurisdictions({ latestOnly: true });

  const federal = all.filter((j) => j.level === "federal");
  const uniqueProvinces = latest.filter((j) => j.level === "provincial");
  const uniqueMunicipalities = latest.filter((j) => j.level === "municipal");

  const formatJurisdictionLine = (
    items: typeof all,
    slug: string,
    province: string,
    level: string,
  ): string => {
    const group = items.filter(
      (j) => j.level === level && j.province === province && j.slug === slug,
    );
    const primary = group[0];
    const years = group.map((g) => `${g.financialYear} (${g.year})`).join(", ");
    const apiSlug = level === "municipal" ? `${province}--${slug}` : slug;
    return `- [${primary.name}](${cleanBase}/api/v1/jurisdictions/${level}/${apiSlug}): Years ${years}; latest spending $${primary.spendingBillions.toFixed(2)}B CAD; source: ${primary.sourceUrl}`;
  };

  const lines: string[] = [
    "# Canada Spends",
    "",
    `> Public Canadian government spending data across federal, provincial, and municipal Public Accounts (${all.length} normalized budget snapshots covering ${federal.length} federal, ${uniqueProvinces.length} provincial, and ${uniqueMunicipalities.length} municipal jurisdictions) plus a searchable database of 2.5M+ federal grant and contract records. Built for journalists, researchers, and AI agents with primary government source citations and CSV/JSON exports.`,
    "",
    "All macro budget figures are reported in billions of Canadian dollars (`*Billions`) unless explicitly suffixed `Cad` (whole CAD dollars per capita) or `Pct` (percentages). Granular federal contract/grant search records are reported in whole CAD dollars.",
    "",
    "## Public Data API",
    "",
    `- [OpenAPI 3.1.0 Specification](${cleanBase}/api/v1/openapi.json): Complete machine-readable schema for all REST endpoints and the MCP endpoint.`,
    `- [List Jurisdictions](${cleanBase}/api/v1/jurisdictions): Filter by \`level\` (\`federal|provincial|municipal\`), \`province\`, \`year\`, \`latest=true\`, and \`format=json|csv\`.`,
    `- [Jurisdiction Budget Detail](${cleanBase}/api/v1/jurisdictions/provincial/ontario): Full spending departments, revenue streams, official citations, optional \`includeSankey=true\`, and \`format=csv\`. Municipal slugs support both \`toronto\` and \`ontario--toronto\`.`,
    `- [Compare Jurisdictions](${cleanBase}/api/v1/compare?level=provincial): Side-by-side matrix by \`ids\` (e.g. \`provincial/ontario/2025,provincial/alberta/2025\`) or \`level\` + \`year\`, with per-capita figures, debt-interest share, property tax per capita, and peer averages/medians (\`format=json|csv\`).`,
    `- [Search Federal Spending (2.5M+ Records)](${cleanBase}/api/v1/search?q=*&sort=amount_desc): Search live federal grants and proactive disclosure contracts by \`q\`, \`payer\`, \`recipient\`, \`award_type\`, \`fiscal_year\`, \`min_amount\`, \`sort\`, \`page\`, \`per_page\`, and \`format=json|csv\`.`,
    `- [Spending Anomalies & Story Leads](${cleanBase}/api/v1/anomalies): Deterministic, source-cited year-over-year surges, per-capita outliers, debt-service flags, and optional granular federal award leads (\`includeGranular=true\`, \`format=json|csv|markdown\`).`,
    "",
    "## Model Context Protocol (MCP)",
    "",
    `- [Remote Streamable HTTP MCP Endpoint](${cleanBase}/api/mcp): JSON-RPC 2.0 MCP server (protocol \`2025-03-26\` and \`2024-11-05\`). \`GET /api/mcp\` returns discovery metadata; \`POST /api/mcp\` executes JSON-RPC requests and batches.`,
    "- Local Stdio MCP Server: Run `npx tsx scripts/mcp-server.ts` inside the repository for newline-delimited JSON-RPC over stdin/stdout.",
    "- MCP Tools: `list_jurisdictions`, `get_jurisdiction_budget`, `compare_jurisdictions`, `search_federal_spending`, `find_spending_anomalies`, `audit_budget_data`.",
    "- MCP Resources: `canadaspends://jurisdictions`, `canadaspends://openapi`, `canadaspends://llms`.",
    "",
    `## Jurisdiction Coverage (${all.length} snapshots across ${latest.length} jurisdictions)`,
    "",
    "### Federal",
    ...latest
      .filter((j) => j.level === "federal")
      .map((j) => formatJurisdictionLine(all, j.slug, j.province, j.level)),
    "",
    "### Provincial",
    ...uniqueProvinces.map((j) =>
      formatJurisdictionLine(all, j.slug, j.province, j.level),
    ),
    "",
    "### Municipal",
    ...uniqueMunicipalities.map((j) =>
      formatJurisdictionLine(all, j.slug, j.province, j.level),
    ),
    "",
    "## Citation Guidelines",
    "",
    "- Always cite the official primary government source URL (`sourceUrl` / `citations[].url`) returned with every budget or federal record alongside the Canada Spends page URL (`webUrl`).",
    "- Distinguish audited Public Accounts actuals (macro jurisdiction budgets) from proactive disclosure contract/grant entries (federal Typesense search, which reflect awarded ceiling values and may span multiple fiscal years or include amendments).",
    "- When quoting per-capita figures, note `populationSource` (`summary` from the jurisdiction's own report vs `statcan_2024` Statistics Canada demographic estimates).",
    "- Verify multi-jurisdiction comparisons account for differing provincial/municipal service mandates (e.g. transit, housing, healthcare, and education responsibilities).",
    "",
  ];

  return lines.join("\n");
}
