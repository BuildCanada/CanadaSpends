"use client";

import { useEffect, useRef, useState } from "react";

const ELFSIGHT_SCRIPT_SRC = "https://static.elfsight.com/platform/platform.js";

export const TwitterFeed = () => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [shouldLoad, setShouldLoad] = useState(false);

  useEffect(() => {
    const node = containerRef.current;
    if (!node || shouldLoad) return;

    if (typeof IntersectionObserver === "undefined") {
      setShouldLoad(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setShouldLoad(true);
          observer.disconnect();
        }
      },
      { rootMargin: "300px" },
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [shouldLoad]);

  useEffect(() => {
    if (!shouldLoad) return;
    if (document.querySelector(`script[src="${ELFSIGHT_SCRIPT_SRC}"]`)) {
      return;
    }

    const script = document.createElement("script");
    script.src = ELFSIGHT_SCRIPT_SRC;
    script.async = true;
    document.body.appendChild(script);
  }, [shouldLoad]);

  return (
    <div ref={containerRef} className="min-h-[500px]">
      {shouldLoad && (
        <div
          className="elfsight-app-5bfcb843-a0ca-4956-a8a7-caf549f97cc3 min-h-[500px]"
          data-elfsight-app-lazy
        />
      )}
    </div>
  );
};
