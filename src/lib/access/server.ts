import type { NextRequest, NextResponse } from "next/server";
import { BRAND_COOKIE, readAccess, readSessionToken, SESSION_COOKIE, type Session } from "./tokens";

/** The verified session for this request, or null. In open (dev) mode there is never one. */
export async function sessionFrom(request: NextRequest): Promise<Session | null> {
  const access = await readAccess();
  if (access.mode !== "enforced") return null;
  return readSessionToken(request.cookies.get(SESSION_COOKIE)?.value, access.config);
}

export function clearAccessCookies(response: NextResponse) {
  response.cookies.delete(SESSION_COOKIE);
  response.cookies.delete(BRAND_COOKIE);
  return response;
}

export function cookieOptions(request: NextRequest, maxAgeSeconds: number, httpOnly: boolean) {
  // Behind a TLS-terminating proxy the app sees http, so trust its forwarded protocol too.
  const https =
    request.nextUrl.protocol === "https:" || request.headers.get("x-forwarded-proto")?.split(",")[0].trim() === "https";
  return {
    httpOnly,
    secure: https,
    // Lax still sends the cookie when the main website links or posts the user here.
    sameSite: "lax" as const,
    path: "/",
    maxAge: maxAgeSeconds,
  };
}
