import { NextResponse } from "next/server";
import {
  CORS_HEADERS,
  PUBLIC_CACHE_CONTROL,
  optionsResponse,
} from "../api/v1/_shared";
import { buildLlmsTxt } from "../api/v1/_spec";

export async function OPTIONS() {
  return optionsResponse();
}

export async function GET() {
  const body = buildLlmsTxt();
  return new NextResponse(body, {
    status: 200,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": PUBLIC_CACHE_CONTROL,
    },
  });
}
