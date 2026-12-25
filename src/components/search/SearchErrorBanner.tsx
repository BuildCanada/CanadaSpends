"use client";

import { AlertCircle, RefreshCw } from "lucide-react";
import { Button } from "@/components/button";
import { cn } from "@/lib/utils";
import { deriveSearchErrorBannerState } from "./searchError";

interface SearchErrorBannerProps {
  status: string;
  error: unknown;
  onRetry: () => void;
  className?: string;
}

export function SearchErrorBanner({
  status,
  error,
  onRetry,
  className,
}: SearchErrorBannerProps) {
  const { isVisible, isRetrying, info } = deriveSearchErrorBannerState(
    status,
    error,
  );

  if (!isVisible || !info) {
    return null;
  }

  return (
    <div
      role="alert"
      aria-live="assertive"
      className={cn(
        "flex flex-wrap items-center justify-between gap-3 rounded-lg border border-auburn-300 bg-auburn-50 px-4 py-3 text-charcoal-1000",
        className,
      )}
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <AlertCircle
          className="h-4 w-4 shrink-0 text-auburn-800"
          aria-hidden="true"
        />
        <p className="text-sm font-medium text-charcoal-1000">{info.message}</p>
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={onRetry}
        disabled={isRetrying}
        className="h-8 border-auburn-300 bg-linen-50 text-auburn-900 hover:bg-auburn-100 hover:text-auburn-950"
      >
        <RefreshCw
          className={cn("h-3.5 w-3.5", isRetrying && "animate-spin")}
          aria-hidden="true"
        />
        <span>{isRetrying ? "Retrying…" : "Retry"}</span>
      </Button>
    </div>
  );
}
