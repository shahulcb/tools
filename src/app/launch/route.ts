import { NextResponse, type NextRequest } from "next/server";
import { clearAccessCookies, cookieOptions } from "@/lib/access/server";
import {
  BRAND_COOKIE,
  brandCookieValue,
  createSessionToken,
  readAccess,
  safeNextPath,
  SESSION_COOKIE,
  verifyLaunchToken,
} from "@/lib/access/tokens";

/**
 * Where the main website sends users. Prefer POST (a form with a `token` field) so the token
 * stays out of browser history and server logs; GET with `?token=` works too.
 */
export async function POST(request: NextRequest) {
  const form = await request.formData().catch(() => null);
  return launch(request, form?.get("token"), form?.get("to"));
}

export async function GET(request: NextRequest) {
  return launch(request, request.nextUrl.searchParams.get("token"), request.nextUrl.searchParams.get("to"));
}

async function launch(request: NextRequest, token: unknown, to: unknown) {
  const access = await readAccess();
  if (access.mode === "open") return redirect(request, safeNextPath(to));
  if (access.mode === "misconfigured") {
    console.error(`Tools access is not configured: ${access.problem}`);
    return redirect(request, "/access?reason=invalid");
  }
  if (typeof token !== "string" || !token) return redirect(request, "/access");

  const result = await verifyLaunchToken(token, access.config);
  if (!result.ok) return clearAccessCookies(redirect(request, `/access?reason=${result.reason}`));

  const maxAge = access.config.sessionHours * 3600;
  const response = redirect(request, safeNextPath(to));
  response.cookies.set(SESSION_COOKIE, await createSessionToken(result.session, access.config), cookieOptions(request, maxAge, true));
  response.cookies.set(BRAND_COOKIE, brandCookieValue(result.session), cookieOptions(request, maxAge, false));
  return response;
}

function redirect(request: NextRequest, path: string) {
  // 303 turns the POST into a GET, so refreshing the page doesn't resubmit the token.
  return NextResponse.redirect(new URL(path, request.url), 303);
}
