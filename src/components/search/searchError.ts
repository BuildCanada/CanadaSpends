export const TYPESENSE_RETRY_CONFIG = {
  connectionTimeoutSeconds: 8,
  numRetries: 2,
  retryIntervalSeconds: 0.5,
  cacheSearchResultsForSeconds: 120,
} as const;

export type SearchErrorKind =
  | "timeout"
  | "network"
  | "rate_limit"
  | "server"
  | "unknown";

export interface SearchErrorInfo {
  kind: SearchErrorKind;
  message: string;
}

export interface SearchErrorBannerState {
  isVisible: boolean;
  isRetrying: boolean;
  info: SearchErrorInfo | null;
}

interface ErrorLike {
  message?: unknown;
  code?: unknown;
  httpStatus?: unknown;
  status?: unknown;
  response?: {
    status?: unknown;
  };
}

function extractErrorDetails(error: unknown): {
  message: string;
  code: string;
  httpStatus: number | undefined;
} {
  if (typeof error === "string") {
    return { message: error, code: "", httpStatus: undefined };
  }

  if (typeof error !== "object" || error === null) {
    return { message: "", code: "", httpStatus: undefined };
  }

  const err = error as ErrorLike;
  const message = typeof err.message === "string" ? err.message : "";
  const code = typeof err.code === "string" ? err.code : "";

  const rawStatus = err.httpStatus ?? err.status ?? err.response?.status;
  const httpStatus =
    typeof rawStatus === "number" && Number.isFinite(rawStatus)
      ? rawStatus
      : undefined;

  return { message, code, httpStatus };
}

export function classifySearchError(error: unknown): SearchErrorInfo {
  const { message, code, httpStatus } = extractErrorDetails(error);

  if (
    code === "ECONNABORTED" ||
    code === "ETIMEDOUT" ||
    /timeout|timed out/i.test(message)
  ) {
    return {
      kind: "timeout",
      message: "Search timed out.",
    };
  }

  if (
    httpStatus === 429 ||
    /\b429\b|too many requests|rate limit/i.test(message)
  ) {
    return {
      kind: "rate_limit",
      message: "Too many search requests. Wait a moment and retry.",
    };
  }

  if (
    (httpStatus !== undefined && httpStatus >= 500 && httpStatus <= 599) ||
    /\b50[0-4]\b|internal server error|bad gateway|service unavailable/i.test(
      message,
    )
  ) {
    return {
      kind: "server",
      message: "The spending search service is temporarily unavailable.",
    };
  }

  if (
    code === "ERR_NETWORK" ||
    code === "ECONNREFUSED" ||
    code === "ENOTFOUND" ||
    /network error|failed to fetch|load failed|connection refused|offline/i.test(
      message,
    )
  ) {
    return {
      kind: "network",
      message: "Could not reach the spending search service.",
    };
  }

  return {
    kind: "unknown",
    message: "Could not load search results.",
  };
}

/**
 * Derives UI banner visibility and retry progress from InstantSearch's
 * `status` (`idle` | `loading` | `stalled` | `error`) and `error` state.
 *
 * InstantSearch keeps `error` populated while a retry is in flight (`loading`
 * or `stalled`) and clears it once a valid response renders (`idle`).
 */
export function deriveSearchErrorBannerState(
  status: string,
  error: unknown,
): SearchErrorBannerState {
  const hasError = Boolean(error) || status === "error";
  if (!hasError) {
    return {
      isVisible: false,
      isRetrying: false,
      info: null,
    };
  }

  const isRetrying = status === "loading" || status === "stalled";

  return {
    isVisible: true,
    isRetrying,
    info: classifySearchError(error),
  };
}

/**
 * Triggers an InstantSearch refresh (which clears the adapter cache and re-runs
 * the query) while guarding against duplicate clicks during an active retry.
 */
export function triggerSearchRetry(
  isRetrying: boolean,
  refresh: () => void,
): boolean {
  if (isRetrying) {
    return false;
  }
  refresh();
  return true;
}
