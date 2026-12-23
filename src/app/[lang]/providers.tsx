// app/providers.tsx
"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, Suspense } from "react";
import type { PostHog } from "posthog-js";

const POSTHOG_KEY = process.env.NEXT_PUBLIC_POSTHOG_KEY;

let posthogPromise: Promise<PostHog | null> | null = null;

function loadPostHog(): Promise<PostHog | null> {
  if (!POSTHOG_KEY) return Promise.resolve(null);
  if (!posthogPromise) {
    posthogPromise = import("posthog-js")
      .then(({ default: posthog }) => {
        posthog.init(POSTHOG_KEY, {
          api_host: "/ph",
          ui_host: "https://us.posthog.com",
          person_profiles: "always", // or 'always' to create profiles for anonymous users as well
          capture_pageview: false, // Disable automatic pageview capture, as we capture manually
          capture_pageleave: true, // Enable pageleave capture
        });
        return posthog;
      })
      .catch(() => {
        posthogPromise = null;
        return null;
      });
  }
  return posthogPromise;
}

function scheduleIdle(fn: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  if (typeof window.requestIdleCallback === "function") {
    const id = window.requestIdleCallback(fn, { timeout: 2000 });
    return () => window.cancelIdleCallback(id);
  }
  const id = setTimeout(fn, 0);
  return () => clearTimeout(id);
}

export function PostHogProvider({ children }: { children: React.ReactNode }) {
  if (!POSTHOG_KEY) {
    return <>{children}</>;
  }

  return (
    <>
      <SuspendedPostHogPageView />
      {children}
    </>
  );
}

function PostHogPageView() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const lastCapturedUrlRef = useRef<string | null>(null);

  // Track pageviews lazily after idle
  useEffect(() => {
    if (!pathname || !POSTHOG_KEY) return;

    let cancelled = false;
    const query = searchParams.toString();
    const url = window.origin + pathname + (query ? `?${query}` : "");

    const cancelIdle = scheduleIdle(() => {
      if (cancelled) return;
      void loadPostHog().then((ph) => {
        if (cancelled || !ph) return;
        if (lastCapturedUrlRef.current === url) return;
        lastCapturedUrlRef.current = url;
        ph.capture("$pageview", { $current_url: url });
      });
    });

    return () => {
      cancelled = true;
      cancelIdle();
    };
  }, [pathname, searchParams]);

  return null;
}

// Wrap PostHogPageView in Suspense to avoid the useSearchParams usage above
// from de-opting the whole app into client-side rendering
// See: https://nextjs.org/docs/messages/deopted-into-client-rendering
function SuspendedPostHogPageView() {
  return (
    <Suspense fallback={null}>
      <PostHogPageView />
    </Suspense>
  );
}
