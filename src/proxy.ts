import { createServerClient } from "@supabase/ssr";
import { type NextRequest, NextResponse } from "next/server";

import { sessionCookieOptions } from "@/db/cookie-options";
import { supabaseEnv } from "@/db/env";
import type { Database } from "@/db/types";
import { parseStaffAccess } from "@/features/auth/access";
import {
  decideNavigation,
  FORBIDDEN_PATH,
  HOME_PATH,
  LOGIN_PATH,
  PASSWORD_CHANGE_PATH,
  type SessionState,
} from "@/features/auth/routes";
import {
  guestLocale,
  type Locale,
  LOCALE_COOKIE,
  LOCALE_HEADER,
  localeCookieOptions,
} from "@/lib/locale";
import {
  contentSecurityPolicy,
  createNonce,
  sha256Source,
  STATIC_SECURITY_HEADERS,
} from "@/lib/security-headers";
import { themeInitScript } from "@/lib/theme";

// Next 16 renamed middleware.ts to proxy.ts. Runs before every page and Server Action request:
// refreshes the session cookie, ends the session of deactivated staff on the very next request,
// sends guests to sign-in, keeps an employee with a temporary password on the password form and
// answers 403 on owner-only pages. It also sets the security headers.
export async function proxy(request: NextRequest) {
  const csp = await requestPolicy(request);
  // Next.js reads the nonce from the request's CSP and puts it on its own scripts.
  request.headers.set("content-security-policy", csp);
  const response = await navigate(request);
  response.headers.set("content-security-policy", csp);
  for (const { key, value } of STATIC_SECURITY_HEADERS) {
    response.headers.set(key, value);
  }
  return response;
}

// The theme script in the root layout is the same on every request: allowed by its hash, so the
// layout does not have to read the nonce.
const themeScriptSource = sha256Source(themeInitScript);

async function requestPolicy(request: NextRequest): Promise<string> {
  const themeScript = await themeScriptSource;
  const proto =
    request.headers.get("x-forwarded-proto") ??
    request.nextUrl.protocol.replace(":", "");
  return contentSecurityPolicy({
    nonce: createNonce(),
    scriptHashes: [themeScript],
    isDev: process.env.NODE_ENV === "development",
    isHttps: proto === "https",
  });
}

async function navigate(request: NextRequest): Promise<NextResponse> {
  let response = NextResponse.next({ request });
  const { url, publishableKey } = supabaseEnv();
  const db = createServerClient<Database>(url, publishableKey, {
    cookieOptions: sessionCookieOptions(),
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list, headers) => {
        for (const { name, value } of list) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of list) {
          response.cookies.set(name, value, options);
        }
        for (const [key, value] of Object.entries(headers)) {
          response.headers.set(key, value);
        }
      },
    },
  });

  const { data } = await db.auth.getClaims();
  const signedIn = Boolean(data?.claims.sub);
  let session: SessionState = { signedIn: false };
  let locale: Locale | null = null;
  if (signedIn) {
    const { data: staffAccess } = await db.rpc("current_staff_access");
    const access = parseStaffAccess(staffAccess);
    session = {
      signedIn: true,
      role: access?.role ?? null,
      mustChangePassword: access?.mustChangePassword ?? false,
    };
    locale = access?.locale ?? null;
  }
  response = withLocale(request, response, locale);

  const { pathname, search } = request.nextUrl;
  const navigation = decideNavigation(pathname, session);

  switch (navigation.kind) {
    case "continue":
      // Pages of a signed-in employee are personal: no browser or shared cache may keep them,
      // or the next person on the same device could be shown the previous one's menu and data.
      if (signedIn) response.headers.set("cache-control", "private, no-store");
      return response;
    case "sign-out-and-continue":
      await db.auth.signOut({ scope: "local" });
      return response;
    case "sign-out-and-login":
      await db.auth.signOut({ scope: "local" });
      return carryCookies(response, NextResponse.redirect(loginUrl(request)));
    case "login":
      return carryCookies(
        response,
        NextResponse.redirect(loginUrl(request, `${pathname}${search}`)),
      );
    case "home":
      return carryCookies(
        response,
        NextResponse.redirect(new URL(HOME_PATH, request.url)),
      );
    case "change-password":
      response.headers.set("cache-control", "private, no-store");
      return carryCookies(
        response,
        NextResponse.redirect(new URL(PASSWORD_CHANGE_PATH, request.url)),
      );
    case "forbidden":
      return carryCookies(
        response,
        NextResponse.rewrite(new URL(FORBIDDEN_PATH, request.url), {
          status: 403,
          request,
        }),
      );
  }
}

/**
 * Puts the request's language where pages read it: the employee's profile when signed in, else the
 * cookie or Accept-Language. The header is always overwritten, so a browser cannot choose it, and
 * the cookie follows the profile, so the sign-in page keeps the language after sign-out.
 */
function withLocale(
  request: NextRequest,
  response: NextResponse,
  profileLocale: Locale | null,
): NextResponse {
  const cookie = request.cookies.get(LOCALE_COOKIE)?.value;
  const locale =
    profileLocale ??
    guestLocale(cookie, request.headers.get("accept-language"));
  request.headers.set(LOCALE_HEADER, locale);
  // Request headers are copied when the response is made: make it again, keeping what was set.
  const next = NextResponse.next({ request });
  for (const item of response.cookies.getAll()) next.cookies.set(item);
  response.headers.forEach((value, key) => {
    if (!key.startsWith("x-middleware-") && key !== "set-cookie") {
      next.headers.set(key, value);
    }
  });
  if (profileLocale && cookie !== profileLocale) {
    next.cookies.set(
      LOCALE_COOKIE,
      profileLocale,
      localeCookieOptions(process.env.NODE_ENV),
    );
  }
  return next;
}

function loginUrl(request: NextRequest, next?: string): URL {
  const url = new URL(LOGIN_PATH, request.url);
  if (next) url.searchParams.set("next", next);
  return url;
}

/** A refreshed or cleared session cookie must survive a redirect or rewrite. */
function carryCookies(from: NextResponse, to: NextResponse): NextResponse {
  for (const cookie of from.cookies.getAll()) to.cookies.set(cookie);
  const cacheControl = from.headers.get("cache-control");
  if (cacheControl) to.headers.set("cache-control", cacheControl);
  return to;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|.*\\.(?:svg|png|jpg|jpeg|gif|webp|avif|ico|txt|xml)$).*)",
  ],
};
