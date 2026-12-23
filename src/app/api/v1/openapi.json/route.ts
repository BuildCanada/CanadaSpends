import { NextRequest, NextResponse } from "next/server";
import { BASE_URL } from "@/lib/constants";
import {
  CORS_HEADERS,
  PUBLIC_CACHE_CONTROL,
  optionsResponse,
} from "../_shared";
import { buildOpenApiSpec } from "../_spec";

export async function OPTIONS() {
  return optionsResponse();
}

export async function GET(request: NextRequest) {
  const origin =
    request.nextUrl.origin && request.nextUrl.origin !== "null"
      ? request.nextUrl.origin
      : BASE_URL;
  const spec = buildOpenApiSpec(
    origin.includes("localhost") ? origin : BASE_URL,
  );

  return NextResponse.json(spec, {
    status: 200,
    headers: {
      ...CORS_HEADERS,
      "Cache-Control": PUBLIC_CACHE_CONTROL,
    },
  });
}
