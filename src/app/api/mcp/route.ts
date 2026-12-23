import { NextRequest, NextResponse } from "next/server";
import { PUBLIC_CACHE_CONTROL, optionsResponse } from "@/app/api/v1/_shared";
import { BASE_URL } from "@/lib/constants";
import {
  DEFAULT_PROTOCOL_VERSION,
  JSON_RPC_ERROR,
  getMcpDiscoveryMetadata,
  handleMcpPayload,
} from "@/lib/mcp/server";

const MCP_CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Accept, Mcp-Session-Id, MCP-Protocol-Version",
  "Access-Control-Expose-Headers": "MCP-Protocol-Version",
};

export async function OPTIONS() {
  return optionsResponse(
    "GET, POST, OPTIONS",
    "Content-Type, Accept, Mcp-Session-Id, MCP-Protocol-Version",
  );
}

export async function GET(request: NextRequest) {
  const origin =
    request.nextUrl.origin && request.nextUrl.origin !== "null"
      ? request.nextUrl.origin
      : BASE_URL;
  const metadata = getMcpDiscoveryMetadata(
    origin.includes("localhost") ? origin : BASE_URL,
  );

  return NextResponse.json(metadata, {
    status: 200,
    headers: {
      ...MCP_CORS_HEADERS,
      "Cache-Control": PUBLIC_CACHE_CONTROL,
      "MCP-Protocol-Version": DEFAULT_PROTOCOL_VERSION,
    },
  });
}

export async function POST(request: NextRequest) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: {
          code: JSON_RPC_ERROR.PARSE_ERROR,
          message: "Parse error: request body is not valid JSON.",
        },
      },
      {
        status: 400,
        headers: {
          ...MCP_CORS_HEADERS,
          "Cache-Control": "no-store",
        },
      },
    );
  }

  try {
    const result = await handleMcpPayload(payload);
    if (result === null) {
      return new NextResponse(null, {
        status: 202,
        headers: {
          ...MCP_CORS_HEADERS,
          "Cache-Control": "no-store",
          "MCP-Protocol-Version": DEFAULT_PROTOCOL_VERSION,
        },
      });
    }

    return NextResponse.json(result, {
      status: 200,
      headers: {
        ...MCP_CORS_HEADERS,
        "Cache-Control": "no-store",
        "MCP-Protocol-Version": DEFAULT_PROTOCOL_VERSION,
      },
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Internal MCP server error.";
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: {
          code: JSON_RPC_ERROR.INTERNAL_ERROR,
          message,
        },
      },
      {
        status: 500,
        headers: {
          ...MCP_CORS_HEADERS,
          "Cache-Control": "no-store",
        },
      },
    );
  }
}
