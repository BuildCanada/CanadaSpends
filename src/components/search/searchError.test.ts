import { describe, it, expect, vi } from "vitest";
import {
  TYPESENSE_RETRY_CONFIG,
  classifySearchError,
  deriveSearchErrorBannerState,
  triggerSearchRetry,
} from "./searchError";

describe("TYPESENSE_RETRY_CONFIG", () => {
  it("sets bounded timeout and retry defaults compatible with Typesense client", () => {
    expect(
      TYPESENSE_RETRY_CONFIG.connectionTimeoutSeconds,
    ).toBeGreaterThanOrEqual(5);
    expect(TYPESENSE_RETRY_CONFIG.connectionTimeoutSeconds).toBeLessThanOrEqual(
      15,
    );
    expect(TYPESENSE_RETRY_CONFIG.numRetries).toBeGreaterThanOrEqual(1);
    expect(TYPESENSE_RETRY_CONFIG.numRetries).toBeLessThanOrEqual(3);
    expect(TYPESENSE_RETRY_CONFIG.retryIntervalSeconds).toBeGreaterThan(0);
    expect(TYPESENSE_RETRY_CONFIG.cacheSearchResultsForSeconds).toBe(120);
  });
});

describe("classifySearchError", () => {
  it("classifies timeout errors from Axios codes and messages", () => {
    expect(
      classifySearchError({
        code: "ECONNABORTED",
        message: "timeout of 8000ms exceeded",
      }),
    ).toEqual({
      kind: "timeout",
      message: "Search timed out.",
    });

    expect(classifySearchError(new Error("Request timed out"))).toEqual({
      kind: "timeout",
      message: "Search timed out.",
    });
  });

  it("classifies 429 rate-limit errors", () => {
    expect(
      classifySearchError({ httpStatus: 429, message: "Too Many Requests" }),
    ).toEqual({
      kind: "rate_limit",
      message: "Too many search requests. Wait a moment and retry.",
    });
  });

  it("classifies 5xx server failures from status codes and response objects", () => {
    expect(
      classifySearchError({
        response: { status: 503 },
        message: "Unavailable",
      }),
    ).toEqual({
      kind: "server",
      message: "The spending search service is temporarily unavailable.",
    });

    expect(classifySearchError(new Error("502 - Bad Gateway"))).toEqual({
      kind: "server",
      message: "The spending search service is temporarily unavailable.",
    });
  });

  it("classifies network connectivity failures", () => {
    expect(
      classifySearchError({ code: "ERR_NETWORK", message: "Network Error" }),
    ).toEqual({
      kind: "network",
      message: "Could not reach the spending search service.",
    });

    expect(
      classifySearchError(new Error("TypeError: Failed to fetch")),
    ).toEqual({
      kind: "network",
      message: "Could not reach the spending search service.",
    });
  });

  it("falls back cleanly for unknown or empty errors", () => {
    expect(classifySearchError(new Error("Unexpected parse failure"))).toEqual({
      kind: "unknown",
      message: "Could not load search results.",
    });
    expect(classifySearchError(null)).toEqual({
      kind: "unknown",
      message: "Could not load search results.",
    });
  });
});

describe("deriveSearchErrorBannerState", () => {
  it("hides banner during idle and normal loading states without errors", () => {
    expect(deriveSearchErrorBannerState("idle", undefined)).toEqual({
      isVisible: false,
      isRetrying: false,
      info: null,
    });
    expect(deriveSearchErrorBannerState("loading", undefined)).toEqual({
      isVisible: false,
      isRetrying: false,
      info: null,
    });
  });

  it("shows banner with retry enabled on error status", () => {
    const state = deriveSearchErrorBannerState(
      "error",
      new Error("Network Error"),
    );

    expect(state.isVisible).toBe(true);
    expect(state.isRetrying).toBe(false);
    expect(state.info?.kind).toBe("network");
  });

  it("marks banner as retrying while refresh is in flight with prior error still present", () => {
    const err = { code: "ECONNABORTED", message: "timeout of 8000ms exceeded" };

    expect(deriveSearchErrorBannerState("loading", err)).toEqual({
      isVisible: true,
      isRetrying: true,
      info: { kind: "timeout", message: "Search timed out." },
    });
    expect(deriveSearchErrorBannerState("stalled", err).isRetrying).toBe(true);
  });

  it("shows fallback banner if status is error even when error object is missing", () => {
    const state = deriveSearchErrorBannerState("error", undefined);
    expect(state).toEqual({
      isVisible: true,
      isRetrying: false,
      info: { kind: "unknown", message: "Could not load search results." },
    });
  });
});

describe("triggerSearchRetry", () => {
  it("calls refresh when not already retrying and blocks duplicate retries", () => {
    const refresh = vi.fn();

    expect(triggerSearchRetry(false, refresh)).toBe(true);
    expect(refresh).toHaveBeenCalledTimes(1);

    expect(triggerSearchRetry(true, refresh)).toBe(false);
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
