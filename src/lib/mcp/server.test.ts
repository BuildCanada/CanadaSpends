import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  GET as getMcpRoute,
  OPTIONS as optionsMcpRoute,
  POST as postMcpRoute,
} from "@/app/api/mcp/route";
import {
  buildTypesenseFilterBy,
  comparisonToCsv,
  jurisdictionsToCsv,
  normalizeFiscalYearFilter,
  normalizeSlugParam,
} from "@/app/api/v1/_shared";
import { buildLlmsTxt, buildOpenApiSpec } from "@/app/api/v1/_spec";
import { GET as getAnomaliesRoute } from "@/app/api/v1/anomalies/route";
import { GET as getCompareRoute } from "@/app/api/v1/compare/route";
import { GET as getJurisdictionDetailRoute } from "@/app/api/v1/jurisdictions/[level]/[slug]/route";
import {
  GET as getJurisdictionsRoute,
  OPTIONS as optionsJurisdictionsRoute,
} from "@/app/api/v1/jurisdictions/route";
import { GET as getOpenApiRoute } from "@/app/api/v1/openapi.json/route";
import { GET as getSearchRoute } from "@/app/api/v1/search/route";
import { GET as getLlmsRoute } from "@/app/llms.txt/route";
import { loadAllJurisdictions } from "@/lib/budgets/loader";
import {
  DEFAULT_PROTOCOL_VERSION,
  JSON_RPC_ERROR,
  MCP_RESOURCES,
  MCP_SERVER_INFO,
  MCP_TOOLS,
  handleMcpPayload,
  handleMcpRequest,
} from "@/lib/mcp/server";

afterEach(() => {
  vi.restoreAllMocks();
});

function makeNextRequest(
  url: string,
  init?: ConstructorParameters<typeof NextRequest>[1],
): NextRequest {
  return new NextRequest(url, init);
}

describe("MCP JSON-RPC 2.0 server lifecycle & protocol", () => {
  it("handles initialize with version negotiation for 2025-03-26, 2024-11-05, and unknown versions", async () => {
    const resLatest = await handleMcpRequest({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-03-26" },
    });
    expect(resLatest?.error).toBeUndefined();
    expect(resLatest?.id).toBe(1);
    const resultLatest = resLatest?.result as Record<string, unknown>;
    expect(resultLatest.protocolVersion).toBe("2025-03-26");
    expect(resultLatest.serverInfo).toEqual(MCP_SERVER_INFO);
    expect(resultLatest.capabilities).toEqual({
      tools: { listChanged: false },
      resources: { subscribe: false, listChanged: false },
    });

    const res2024 = await handleMcpRequest({
      jsonrpc: "2.0",
      id: "init-2024",
      method: "initialize",
      params: { protocolVersion: "2024-11-05" },
    });
    expect((res2024?.result as Record<string, unknown>).protocolVersion).toBe(
      "2024-11-05",
    );

    const resFallback = await handleMcpRequest({
      jsonrpc: "2.0",
      id: 2,
      method: "initialize",
      params: { protocolVersion: "2099-01-01" },
    });
    expect(
      (resFallback?.result as Record<string, unknown>).protocolVersion,
    ).toBe(DEFAULT_PROTOCOL_VERSION);
  });

  it("returns null for notifications/initialized without id and responds to ping", async () => {
    const notif = await handleMcpRequest({
      jsonrpc: "2.0",
      method: "notifications/initialized",
    });
    expect(notif).toBeNull();

    const ping = await handleMcpRequest({
      jsonrpc: "2.0",
      id: 99,
      method: "ping",
    });
    expect(ping).toEqual({ jsonrpc: "2.0", id: 99, result: {} });
  });

  it("handles JSON-RPC batches and rejects empty batches", async () => {
    const batchResult = await handleMcpPayload([
      { jsonrpc: "2.0", method: "notifications/initialized" },
      { jsonrpc: "2.0", id: 1, method: "ping" },
      { jsonrpc: "2.0", id: 2, method: "resources/list" },
    ]);
    expect(Array.isArray(batchResult)).toBe(true);
    const arr = batchResult as Array<{ id: number }>;
    expect(arr).toHaveLength(2);
    expect(arr.map((r) => r.id)).toEqual([1, 2]);

    const emptyBatch = await handleMcpPayload([]);
    expect(Array.isArray(emptyBatch)).toBe(false);
    expect((emptyBatch as { error?: { code: number } })?.error?.code).toBe(
      JSON_RPC_ERROR.INVALID_REQUEST,
    );
  });

  it("returns proper JSON-RPC errors for invalid requests, unknown methods, unknown tools, and invalid params", async () => {
    const badReq = await handleMcpRequest("not-an-object");
    expect(badReq?.error?.code).toBe(JSON_RPC_ERROR.INVALID_REQUEST);

    const badVersion = await handleMcpRequest({
      jsonrpc: "1.0",
      id: 1,
      method: "ping",
    });
    expect(badVersion?.error?.code).toBe(JSON_RPC_ERROR.INVALID_REQUEST);

    const unknownMethod = await handleMcpRequest({
      jsonrpc: "2.0",
      id: 2,
      method: "nonexistent/method",
    });
    expect(unknownMethod?.error?.code).toBe(JSON_RPC_ERROR.METHOD_NOT_FOUND);

    const unknownTool = await handleMcpRequest({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "drop_tables", arguments: {} },
    });
    expect(unknownTool?.error?.code).toBe(JSON_RPC_ERROR.INVALID_PARAMS);

    const missingToolName = await handleMcpRequest({
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: {},
    });
    expect(missingToolName?.error?.code).toBe(JSON_RPC_ERROR.INVALID_PARAMS);

    const unknownResource = await handleMcpRequest({
      jsonrpc: "2.0",
      id: 5,
      method: "resources/read",
      params: { uri: "canadaspends://does-not-exist" },
    });
    expect(unknownResource?.error?.code).toBe(
      JSON_RPC_ERROR.RESOURCE_NOT_FOUND,
    );
  });
});

describe("MCP tools/list & tools/call", () => {
  it("lists all 6 documented tools with schemas and read-only annotations", async () => {
    const res = await handleMcpRequest({
      jsonrpc: "2.0",
      id: 10,
      method: "tools/list",
    });
    const tools = (res?.result as { tools: typeof MCP_TOOLS }).tools;
    expect(tools).toHaveLength(6);
    expect(tools.map((t) => t.name)).toEqual([
      "list_jurisdictions",
      "get_jurisdiction_budget",
      "compare_jurisdictions",
      "search_federal_spending",
      "find_spending_anomalies",
      "audit_budget_data",
    ]);
    for (const tool of tools) {
      expect(tool.annotations.readOnlyHint).toBe(true);
      expect(tool.inputSchema).toBeTruthy();
    }
  });

  it("calls list_jurisdictions with level and latestOnly filters", async () => {
    const allRes = await handleMcpRequest({
      jsonrpc: "2.0",
      id: 11,
      method: "tools/call",
      params: {
        name: "list_jurisdictions",
        arguments: { level: "provincial", latestOnly: true },
      },
    });
    const result = allRes?.result as {
      isError: boolean;
      content: Array<{ type: string; text: string }>;
      structuredContent: {
        count: number;
        jurisdictions: Array<{
          id: string;
          level: string;
          slug: string;
          sourceUrl: string;
          webUrl: string;
        }>;
      };
    };

    expect(result.isError).toBe(false);
    expect(result.content[0].type).toBe("text");
    expect(result.structuredContent.count).toBeGreaterThanOrEqual(3);
    const slugs = result.structuredContent.jurisdictions.map((j) => j.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const j of result.structuredContent.jurisdictions) {
      expect(j.level).toBe("provincial");
      expect(j.sourceUrl).toMatch(/^https?:\/\//);
      expect(j.webUrl).toMatch(/^https:\/\/canadaspends\.com\/en\//);
    }
  });

  it("calls get_jurisdiction_budget for provincial, federal, and municipal (both toronto and ontario--toronto)", async () => {
    const ontarioRes = await handleMcpRequest({
      jsonrpc: "2.0",
      id: 12,
      method: "tools/call",
      params: {
        name: "get_jurisdiction_budget",
        arguments: { level: "provincial", slug: "ontario", year: "2025" },
      },
    });
    const ontarioPayload = (
      ontarioRes?.result as {
        isError: boolean;
        structuredContent: {
          jurisdiction: {
            id: string;
            spendingBillions: number;
            sourceUrl: string;
          };
          departments: Array<{ name: string; amountBillions: number }>;
          revenueStreams: Array<{ name: string }>;
          citations: Array<{ url: string }>;
          availableYears: string[];
        };
      }
    ).structuredContent;

    expect(ontarioPayload.jurisdiction.id).toBe("provincial/ontario/2025");
    expect(ontarioPayload.jurisdiction.spendingBillions).toBeGreaterThan(200);
    expect(ontarioPayload.departments.length).toBeGreaterThan(5);
    expect(ontarioPayload.revenueStreams.length).toBeGreaterThan(0);
    expect(ontarioPayload.citations[0].url).toMatch(/^https?:\/\//);
    expect(ontarioPayload.availableYears).toContain("2025");

    const torontoPlain = await handleMcpRequest({
      jsonrpc: "2.0",
      id: 13,
      method: "tools/call",
      params: {
        name: "get_jurisdiction_budget",
        arguments: { level: "municipal", slug: "toronto" },
      },
    });
    const torontoQualified = await handleMcpRequest({
      jsonrpc: "2.0",
      id: 14,
      method: "tools/call",
      params: {
        name: "get_jurisdiction_budget",
        arguments: {
          level: "municipal",
          slug: "ontario--toronto",
          includeDepartments: false,
        },
      },
    });

    const p1 = (
      torontoPlain?.result as {
        structuredContent: {
          jurisdiction: { id: string };
          departments?: unknown[];
        };
      }
    ).structuredContent;
    const p2 = (
      torontoQualified?.result as {
        structuredContent: {
          jurisdiction: { id: string };
          departments?: unknown[];
        };
      }
    ).structuredContent;

    expect(p1.jurisdiction.id).toBe("municipal/ontario/toronto/2024");
    expect(p2.jurisdiction.id).toBe("municipal/ontario/toronto/2024");
    expect(p1.departments?.length).toBeGreaterThan(0);
    expect(p2.departments).toBeUndefined();

    const missing = await handleMcpRequest({
      jsonrpc: "2.0",
      id: 15,
      method: "tools/call",
      params: {
        name: "get_jurisdiction_budget",
        arguments: { level: "municipal", slug: "atlantis" },
      },
    });
    expect((missing?.result as { isError: boolean }).isError).toBe(true);
  });

  it("calls compare_jurisdictions by ids and by level with peer averages/medians", async () => {
    const byIds = await handleMcpRequest({
      jsonrpc: "2.0",
      id: 16,
      method: "tools/call",
      params: {
        name: "compare_jurisdictions",
        arguments: {
          ids: ["provincial/ontario/2025", "provincial/alberta/2025"],
        },
      },
    });
    const byIdsData = (
      byIds?.result as {
        isError: boolean;
        structuredContent: {
          count: number;
          comparedIds: string[];
          peerStats: {
            perCapitaSpendingCad: {
              average: number;
              median: number;
              count: number;
            };
            debtInterestShareOfRevenuePct: { average: number; count: number };
          };
          matrix: Array<{
            id: string;
            sourceUrl: string;
            vsPeerAverage: { perCapitaSpendingDiffCad: number | null };
          }>;
        };
      }
    ).structuredContent;

    expect(byIdsData.count).toBe(2);
    expect(byIdsData.comparedIds).toEqual([
      "provincial/ontario/2025",
      "provincial/alberta/2025",
    ]);
    expect(byIdsData.peerStats.perCapitaSpendingCad.count).toBe(2);
    expect(byIdsData.peerStats.perCapitaSpendingCad.average).toBeGreaterThan(
      10000,
    );
    expect(byIdsData.matrix[0].sourceUrl).toMatch(/^https?:\/\//);
    expect(
      byIdsData.matrix[0].vsPeerAverage.perCapitaSpendingDiffCad,
    ).not.toBeNull();

    const byLevel = await handleMcpRequest({
      jsonrpc: "2.0",
      id: 17,
      method: "tools/call",
      params: {
        name: "compare_jurisdictions",
        arguments: { level: "municipal", year: "2024" },
      },
    });
    const byLevelData = (
      byLevel?.result as {
        structuredContent: {
          count: number;
          peerStats: {
            propertyTaxPerCapitaCad: { average: number; median: number } | null;
          };
        };
      }
    ).structuredContent;
    expect(byLevelData.count).toBeGreaterThanOrEqual(3);
    expect(byLevelData.peerStats.propertyTaxPerCapitaCad).not.toBeNull();
  });

  it("calls search_federal_spending with mocked Typesense fetch and builds filters cleanly", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          found: 1,
          page: 1,
          search_time_ms: 4,
          hits: [
            {
              document: {
                id: "2025233",
                key: "1057419",
                recipient: "MCKINSEY & COMPANY CANADA",
                recipient_type: "vendor",
                payer: "Public Services and Procurement Canada",
                program: "Management consulting",
                description: "Advisory services",
                amount: 29620266,
                award_type: "contract",
                fiscal_year: "2022-2023",
                province: "Ontario",
                country: "Canada",
                type: "canada-spends.db/contracts",
                is_aggregated: false,
                source_url: "https://search.open.canada.ca/contracts/1057419",
                timestamp: "2022-05-01",
                search_1: "internal-search-blob",
              },
            },
          ],
          facet_counts: [
            {
              field_name: "award_type",
              counts: [{ value: "contract", count: 1 }],
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const res = await handleMcpRequest({
      jsonrpc: "2.0",
      id: 18,
      method: "tools/call",
      params: {
        name: "search_federal_spending",
        arguments: {
          query: "consulting",
          payer: "Public Services and Procurement Canada",
          awardType: "contract",
          fiscalYear: "2022-23",
          minAmount: 1000000,
          sort: "amount_desc",
          limit: 5,
        },
      },
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const calledUrl = new URL(String(fetchMock.mock.calls[0][0]));
    expect(calledUrl.searchParams.get("q")).toBe("consulting");
    expect(calledUrl.searchParams.get("sort_by")).toBe("amount:desc");
    expect(calledUrl.searchParams.get("per_page")).toBe("5");
    expect(calledUrl.searchParams.get("filter_by")).toContain(
      "fiscal_year:=`2022-2023`",
    );
    expect(calledUrl.searchParams.get("filter_by")).toContain(
      "amount:>=1000000",
    );

    const data = (
      res?.result as {
        isError: boolean;
        structuredContent: {
          found: number;
          records: Array<Record<string, unknown>>;
          facets: Record<string, unknown>;
        };
      }
    ).structuredContent;

    expect(data.found).toBe(1);
    expect(data.records).toHaveLength(1);
    expect(data.records[0].sourceUrl).toBe(
      "https://search.open.canada.ca/contracts/1057419",
    );
    expect(data.records[0].webUrl).toBe(
      "https://canadaspends.com/en/search/contracts/1057419",
    );
    expect(data.records[0]).not.toHaveProperty("search_1");
  });

  it("calls find_spending_anomalies and returns source-cited macro anomalies", async () => {
    const res = await handleMcpRequest({
      jsonrpc: "2.0",
      id: 19,
      method: "tools/call",
      params: {
        name: "find_spending_anomalies",
        arguments: { includeGranular: false, limit: 10 },
      },
    });

    const data = (
      res?.result as {
        isError: boolean;
        structuredContent: {
          count: number;
          jurisdictionsAnalyzed: number;
          leads: Array<{
            id: string;
            headline: string;
            severity: string;
            caveat: string;
            citations: Array<{ label: string; url: string }>;
          }>;
        };
      }
    ).structuredContent;

    expect((res?.result as { isError: boolean }).isError).toBe(false);
    expect(data.jurisdictionsAnalyzed).toBeGreaterThanOrEqual(8);
    expect(data.count).toBeGreaterThan(0);
    expect(data.count).toBeLessThanOrEqual(10);
    for (const lead of data.leads) {
      expect(lead.headline.length).toBeGreaterThan(5);
      expect(lead.caveat.length).toBeGreaterThan(5);
      expect(lead.citations.length).toBeGreaterThan(0);
      expect(lead.citations[0].url).toMatch(/^https?:\/\//);
    }
  });

  it("calls audit_budget_data in default and strict mode", async () => {
    const standardRes = await handleMcpRequest({
      jsonrpc: "2.0",
      id: 20,
      method: "tools/call",
      params: {
        name: "audit_budget_data",
        arguments: { strict: false },
      },
    });
    const strictRes = await handleMcpRequest({
      jsonrpc: "2.0",
      id: 21,
      method: "tools/call",
      params: {
        name: "audit_budget_data",
        arguments: { strict: true, level: "provincial" },
      },
    });

    const standardData = (
      standardRes?.result as {
        structuredContent: {
          strict: boolean;
          totalChecked: number;
          passedCount: number;
          failedCount: number;
          reports: Array<{
            id: string;
            sourceUrl: string | null;
            checks: unknown[];
          }>;
        };
      }
    ).structuredContent;
    const strictData = (
      strictRes?.result as {
        structuredContent: {
          strict: boolean;
          totalChecked: number;
          reports: Array<{ id: string }>;
        };
      }
    ).structuredContent;

    expect(standardData.strict).toBe(false);
    expect(standardData.totalChecked).toBeGreaterThanOrEqual(7);
    expect(standardData.passedCount + standardData.failedCount).toBe(
      standardData.totalChecked,
    );
    expect(standardData.reports[0].checks.length).toBeGreaterThan(0);
    expect(standardData.reports[0].sourceUrl).toMatch(/^https?:\/\//);

    expect(strictData.strict).toBe(true);
    expect(strictData.totalChecked).toBeGreaterThanOrEqual(3);
    expect(
      strictData.reports.every((r) => r.id.startsWith("provincial/")),
    ).toBe(true);
  });
});

describe("MCP resources/list & resources/read", () => {
  it("lists and reads all 3 canadaspends:// resources", async () => {
    const listRes = await handleMcpRequest({
      jsonrpc: "2.0",
      id: 30,
      method: "resources/list",
    });
    const resources = (listRes?.result as { resources: typeof MCP_RESOURCES })
      .resources;
    expect(resources.map((r) => r.uri)).toEqual([
      "canadaspends://jurisdictions",
      "canadaspends://openapi",
      "canadaspends://llms",
    ]);

    const jurisdictionsRead = await handleMcpRequest({
      jsonrpc: "2.0",
      id: 31,
      method: "resources/read",
      params: { uri: "canadaspends://jurisdictions" },
    });
    const jContents = (
      jurisdictionsRead?.result as {
        contents: Array<{ uri: string; mimeType: string; text: string }>;
      }
    ).contents[0];
    expect(jContents.mimeType).toBe("application/json");
    const parsedJurisdictions = JSON.parse(jContents.text) as {
      count: number;
      jurisdictions: unknown[];
    };
    expect(parsedJurisdictions.count).toBe(loadAllJurisdictions().length);

    const openApiRead = await handleMcpRequest({
      jsonrpc: "2.0",
      id: 32,
      method: "resources/read",
      params: { uri: "canadaspends://openapi" },
    });
    const oContents = (
      openApiRead?.result as {
        contents: Array<{ mimeType: string; text: string }>;
      }
    ).contents[0];
    const parsedSpec = JSON.parse(oContents.text) as {
      openapi: string;
      paths: Record<string, unknown>;
    };
    expect(parsedSpec.openapi).toBe("3.1.0");
    expect(Object.keys(parsedSpec.paths)).toEqual(
      expect.arrayContaining([
        "/api/v1/jurisdictions",
        "/api/v1/jurisdictions/{level}/{slug}",
        "/api/v1/compare",
        "/api/v1/search",
        "/api/v1/anomalies",
        "/api/v1/openapi.json",
        "/api/mcp",
        "/llms.txt",
      ]),
    );

    const llmsRead = await handleMcpRequest({
      jsonrpc: "2.0",
      id: 33,
      method: "resources/read",
      params: { uri: "canadaspends://llms" },
    });
    const lContents = (
      llmsRead?.result as {
        contents: Array<{ mimeType: string; text: string }>;
      }
    ).contents[0];
    expect(lContents.mimeType).toBe("text/plain");
    expect(lContents.text).toContain("# Canada Spends");
    expect(lContents.text).toContain("/api/v1/openapi.json");
    expect(lContents.text).toContain("/api/mcp");
  });
});

describe("REST API routes, OpenAPI, llms.txt & CSV helpers", () => {
  it("serves GET /api/v1/jurisdictions in JSON and CSV with CORS and Cache-Control", async () => {
    const jsonRes = await getJurisdictionsRoute(
      makeNextRequest(
        "https://canadaspends.com/api/v1/jurisdictions?level=provincial&latest=true",
      ),
    );
    expect(jsonRes.status).toBe(200);
    expect(jsonRes.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(jsonRes.headers.get("Cache-Control")).toBe(
      "public, s-maxage=3600, stale-while-revalidate=86400",
    );
    const body = (await jsonRes.json()) as {
      source: string;
      generatedAt: string;
      count: number;
      jurisdictions: Array<{ level: string }>;
    };
    expect(body.source).toContain("Canada Spends");
    expect(body.generatedAt).toBeTruthy();
    expect(body.count).toBe(body.jurisdictions.length);
    expect(body.jurisdictions.every((j) => j.level === "provincial")).toBe(
      true,
    );

    const csvRes = await getJurisdictionsRoute(
      makeNextRequest(
        "https://canadaspends.com/api/v1/jurisdictions?level=municipal&format=csv",
      ),
    );
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers.get("Content-Type")).toBe("text/csv; charset=utf-8");
    expect(csvRes.headers.get("Content-Disposition")).toContain("attachment");
    const csvText = await csvRes.text();
    expect(csvText.split("\n")[0]).toContain("per_capita_spending_cad");
    expect(csvText).toContain("municipal/ontario/toronto/2024");

    const badRes = await getJurisdictionsRoute(
      makeNextRequest(
        "https://canadaspends.com/api/v1/jurisdictions?level=mars",
      ),
    );
    expect(badRes.status).toBe(400);

    const optRes = await optionsJurisdictionsRoute();
    expect(optRes.status).toBe(204);
    expect(optRes.headers.get("Access-Control-Allow-Origin")).toBe("*");
  });

  it("serves GET /api/v1/jurisdictions/[level]/[slug] with toronto, ontario--toronto, includeSankey, and CSV", async () => {
    const torontoRes = await getJurisdictionDetailRoute(
      makeNextRequest(
        "https://canadaspends.com/api/v1/jurisdictions/municipal/ontario--toronto?includeSankey=true",
      ),
      {
        params: Promise.resolve({
          level: "municipal",
          slug: "ontario--toronto",
        }),
      },
    );
    expect(torontoRes.status).toBe(200);
    const torontoJson = (await torontoRes.json()) as {
      count: number;
      jurisdiction: { id: string; propertyTaxPerCapitaCad: number | null };
      sankey: { spending: number; revenue: number };
      citations: Array<{ url: string }>;
    };
    expect(torontoJson.count).toBe(1);
    expect(torontoJson.jurisdiction.id).toBe("municipal/ontario/toronto/2024");
    expect(torontoJson.sankey.spending).toBeGreaterThan(10);
    expect(torontoJson.citations[0].url).toMatch(/^https?:\/\//);

    const fedRes = await getJurisdictionDetailRoute(
      makeNextRequest(
        "https://canadaspends.com/api/v1/jurisdictions/federal/canada?includeSankey=true",
      ),
      { params: Promise.resolve({ level: "federal", slug: "canada" }) },
    );
    expect(fedRes.status).toBe(200);
    const fedJson = (await fedRes.json()) as { sankey: { spending: number } };
    expect(fedJson.sankey.spending).toBeGreaterThan(500);

    const csvRes = await getJurisdictionDetailRoute(
      makeNextRequest(
        "https://canadaspends.com/api/v1/jurisdictions/provincial/ontario?year=2025&format=csv",
      ),
      { params: Promise.resolve({ level: "provincial", slug: "ontario" }) },
    );
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers.get("Content-Type")).toBe("text/csv; charset=utf-8");
    const csv = await csvRes.text();
    expect(csv).toContain("section,category,subcategory");
    expect(csv).toContain("spending");
    expect(csv).toContain("revenue");

    const notFoundRes = await getJurisdictionDetailRoute(
      makeNextRequest(
        "https://canadaspends.com/api/v1/jurisdictions/provincial/unknown",
      ),
      { params: Promise.resolve({ level: "provincial", slug: "unknown" }) },
    );
    expect(notFoundRes.status).toBe(404);
  });

  it("serves GET /api/v1/compare in JSON and CSV", async () => {
    const res = await getCompareRoute(
      makeNextRequest(
        "https://canadaspends.com/api/v1/compare?ids=provincial/ontario/2025,provincial/alberta/2025",
      ),
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      count: number;
      peerStats: { perCapitaSpendingCad: { average: number; median: number } };
      matrix: Array<{ id: string }>;
    };
    expect(json.count).toBe(2);
    expect(json.peerStats.perCapitaSpendingCad.average).toBeGreaterThan(0);

    const csvRes = await getCompareRoute(
      makeNextRequest(
        "https://canadaspends.com/api/v1/compare?level=municipal&year=2024&format=csv",
      ),
    );
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers.get("Content-Type")).toBe("text/csv; charset=utf-8");
    const csv = await csvRes.text();
    expect(csv).toContain("peer_avg_per_capita_spending_cad");
    expect(csv).toContain("property_tax_per_capita_cad");

    const badRes = await getCompareRoute(
      makeNextRequest("https://canadaspends.com/api/v1/compare"),
    );
    expect(badRes.status).toBe(400);
  });

  it("serves GET /api/v1/anomalies in JSON, CSV, and Markdown", async () => {
    const jsonRes = await getAnomaliesRoute(
      makeNextRequest(
        "https://canadaspends.com/api/v1/anomalies?includeGranular=false&limit=5",
      ),
    );
    expect(jsonRes.status).toBe(200);
    const json = (await jsonRes.json()) as {
      count: number;
      leads: Array<{ id: string }>;
    };
    expect(json.count).toBeGreaterThan(0);
    expect(json.count).toBeLessThanOrEqual(5);

    const csvRes = await getAnomaliesRoute(
      makeNextRequest(
        "https://canadaspends.com/api/v1/anomalies?includeGranular=false&limit=5&format=csv",
      ),
    );
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers.get("Content-Type")).toBe("text/csv; charset=utf-8");
    expect(await csvRes.text()).toContain("primary_citation_url");

    const mdRes = await getAnomaliesRoute(
      makeNextRequest(
        "https://canadaspends.com/api/v1/anomalies?includeGranular=false&limit=5&format=markdown",
      ),
    );
    expect(mdRes.status).toBe(200);
    expect(mdRes.headers.get("Content-Type")).toBe(
      "text/markdown; charset=utf-8",
    );
    expect(await mdRes.text()).toContain("# Canada Spends");
  });

  it("serves GET /api/v1/search in JSON and CSV via mocked Typesense", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            found: 1,
            page: 1,
            search_time_ms: 3,
            hits: [
              {
                document: {
                  id: "1",
                  key: "abc",
                  recipient: "ACME CANADA INC.",
                  payer: "National Defence",
                  program: "Equipment",
                  description: "Supply contract",
                  amount: 2500000,
                  award_type: "contract",
                  fiscal_year: "2023-2024",
                  province: "Ontario",
                  country: "Canada",
                  type: "canada-spends.db/contracts",
                  is_aggregated: false,
                  source_url: "https://open.canada.ca/example",
                },
              },
            ],
            facet_counts: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
    );

    const jsonRes = await getSearchRoute(
      makeNextRequest(
        "https://canadaspends.com/api/v1/search?q=equipment&award_type=contract&min_amount=1000000&sort=amount_desc",
      ),
    );
    expect(jsonRes.status).toBe(200);
    const body = (await jsonRes.json()) as {
      count: number;
      found: number;
      records: Array<{ recipient: string; sourceUrl: string }>;
    };
    expect(body.count).toBe(1);
    expect(body.records[0].recipient).toBe("ACME CANADA INC.");
    expect(body.records[0].sourceUrl).toBe("https://open.canada.ca/example");

    const csvRes = await getSearchRoute(
      makeNextRequest(
        "https://canadaspends.com/api/v1/search?q=equipment&format=csv",
      ),
    );
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers.get("Content-Type")).toBe("text/csv; charset=utf-8");
    expect(await csvRes.text()).toContain("ACME CANADA INC.");
  });

  it("serves GET /api/v1/openapi.json, GET /llms.txt, and GET/POST/OPTIONS /api/mcp", async () => {
    const openapiRes = await getOpenApiRoute(
      makeNextRequest("https://canadaspends.com/api/v1/openapi.json"),
    );
    expect(openapiRes.status).toBe(200);
    const spec = (await openapiRes.json()) as { openapi: string };
    expect(spec.openapi).toBe("3.1.0");

    const llmsRes = await getLlmsRoute();
    expect(llmsRes.status).toBe(200);
    expect(llmsRes.headers.get("Content-Type")).toBe(
      "text/plain; charset=utf-8",
    );
    const llmsText = await llmsRes.text();
    expect(llmsText).toContain("# Canada Spends");
    expect(llmsText).toContain("Citation Guidelines");

    const mcpGet = await getMcpRoute(
      makeNextRequest("https://canadaspends.com/api/mcp"),
    );
    expect(mcpGet.status).toBe(200);
    expect(mcpGet.headers.get("Access-Control-Allow-Origin")).toBe("*");
    const mcpMeta = (await mcpGet.json()) as {
      tools: unknown[];
      resources: unknown[];
    };
    expect(mcpMeta.tools).toHaveLength(6);
    expect(mcpMeta.resources).toHaveLength(3);

    const mcpPost = await postMcpRoute(
      makeNextRequest("https://canadaspends.com/api/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
      }),
    );
    expect(mcpPost.status).toBe(200);
    expect(await mcpPost.json()).toEqual({ jsonrpc: "2.0", id: 1, result: {} });

    const mcpNotif = await postMcpRoute(
      makeNextRequest("https://canadaspends.com/api/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          method: "notifications/initialized",
        }),
      }),
    );
    expect(mcpNotif.status).toBe(202);

    const mcpBadJson = await postMcpRoute(
      makeNextRequest("https://canadaspends.com/api/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{broken-json",
      }),
    );
    expect(mcpBadJson.status).toBe(400);
    const badJsonBody = (await mcpBadJson.json()) as {
      error: { code: number };
    };
    expect(badJsonBody.error.code).toBe(JSON_RPC_ERROR.PARSE_ERROR);

    const mcpOpt = await optionsMcpRoute();
    expect(mcpOpt.status).toBe(204);
    expect(mcpOpt.headers.get("Access-Control-Allow-Methods")).toContain(
      "POST",
    );
  });

  it("validates pure helper functions (slug normalization, fiscal year normalization, Typesense filters, OpenAPI, CSV)", () => {
    expect(normalizeSlugParam("ontario--toronto")).toBe("ontario/toronto");
    expect(normalizeSlugParam("british-columbia--vancouver")).toBe(
      "british-columbia/vancouver",
    );
    expect(normalizeFiscalYearFilter("2023-24")).toBe("2023-2024");
    expect(normalizeFiscalYearFilter("2023-2024")).toBe("2023-2024");

    const filter = buildTypesenseFilterBy({
      payers: ["National Defence"],
      recipients: ["Airbus"],
      awardType: "contract",
      fiscalYear: "2023-24",
      minAmount: 500000,
    });
    expect(filter).toBe(
      "payer:`National Defence` && recipient:`Airbus` && award_type:=`contract` && fiscal_year:=`2023-2024` && amount:>=500000",
    );

    const spec = buildOpenApiSpec("https://canadaspends.com");
    expect(spec.openapi).toBe("3.1.0");
    expect(buildLlmsTxt("https://canadaspends.com")).toContain(
      "https://canadaspends.com/api/v1/openapi.json",
    );

    const jurisdictionsCsv = jurisdictionsToCsv(loadAllJurisdictions());
    expect(jurisdictionsCsv.trim().split("\n").length).toBeGreaterThan(5);

    const emptyCompareCsv = comparisonToCsv({
      comparedIds: [],
      unresolvedIds: [],
      peerStats: {
        spendingBillions: null,
        revenueBillions: null,
        surplusDeficitBillions: null,
        perCapitaSpendingCad: null,
        perCapitaRevenueCad: null,
        debtInterestShareOfRevenuePct: null,
        netDebtPerCapitaCad: null,
        propertyTaxPerCapitaCad: null,
      },
      matrix: [],
    });
    expect(emptyCompareCsv).toContain("peer_avg_per_capita_spending_cad");
  });
});
