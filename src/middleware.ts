/*
 * For more info see
 * https://nextjs.org/docs/app/building-your-application/routing/internationalization
 * */
import { type NextRequest, NextResponse } from "next/server";

import Negotiator from "negotiator";
import { locales } from "./locales";

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  const pathnameHasLocale = locales.some(
    (locale) => pathname.startsWith(`/${locale}/`) || pathname === `/${locale}`,
  );

  const pathnameIsPostHog = pathname === "/ph" || pathname.startsWith("/ph/");
  const pathnameIsApi = pathname.startsWith("/api/");
  const pathnameIsSitemap = pathname === "/sitemap.xml";
  const pathnameIsRobots = pathname === "/robots.txt";
  const pathnameIsLlms = pathname === "/llms.txt";

  if (
    pathnameHasLocale ||
    pathnameIsPostHog ||
    pathnameIsApi ||
    pathnameIsSitemap ||
    pathnameIsRobots ||
    pathnameIsLlms
  )
    return;

  // Redirect if there is no locale
  const locale = getRequestLocale(request.headers);
  request.nextUrl.pathname = `/${locale}${pathname}`;
  // e.g. incoming request is /products
  // The new URL is now /en/products
  return NextResponse.redirect(request.nextUrl);
}

function getRequestLocale(requestHeaders: Headers): string {
  const langHeader = requestHeaders.get("accept-language") || undefined;
  const languages = new Negotiator({
    headers: { "accept-language": langHeader },
  }).languages(locales.slice());

  const activeLocale = languages[0] || locales[0] || "en";

  return activeLocale;
}

export const config = {
  matcher: [
    /*
     * Match all request paths except:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - api/ (API routes)
     * - ph and ph/ (PostHog proxy)
     * - en, en/, fr, fr/ (already-localized routes)
     * - llms.txt, robots.txt, sitemap.xml, favicon.ico
     * - static assets & machine-readable files
     */
    "/((?!_next/static|_next/image|api/|ph(?:/|$)|(?:en|fr)(?:/|$)|llms\\.txt|robots\\.txt|sitemap\\.xml|favicon\\.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|avif|ico|woff2?|txt|xml|json|webmanifest)$).*)",
  ],
};
