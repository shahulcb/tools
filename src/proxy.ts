import { NextResponse, type NextRequest } from "next/server";
import { clearAccessCookies } from "@/lib/access/server";
import { readAccess, readSessionToken, SESSION_COOKIE } from "@/lib/access/tokens";
import { ADMIN_COOKIE, ADMIN_PATH } from "@/lib/admin/session";

/**
 * The admin area has its own sign-in and is not part of the tools, so the main website's session doesn't apply to it.
 * This is only a quick first look, to send a visitor with no admin cookie to the sign-in page at once. Whether the
 * cookie is genuine is checked by each admin page and action, where the data is.
 */
function adminGate(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const isOpen = path === `${ADMIN_PATH}/login` || path === `${ADMIN_PATH}/forgot`;
  if (isOpen || request.cookies.has(ADMIN_COOKIE)) return NextResponse.next();
  return NextResponse.redirect(new URL(`${ADMIN_PATH}/login`, request.url));
}

/** Every page needs a session that started from the main website. */
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (pathname === ADMIN_PATH || pathname.startsWith(`${ADMIN_PATH}/`)) return adminGate(request);

  const access = await readAccess();
  if (access.mode === "open") return NextResponse.next();
  if (access.mode === "misconfigured") {
    console.error(`Tools access is not configured: ${access.problem}`);
    return NextResponse.redirect(new URL("/access", request.url));
  }

  const cookie = request.cookies.get(SESSION_COOKIE)?.value;
  if (await readSessionToken(cookie, access.config)) return NextResponse.next();

  const url = new URL("/access", request.url);
  if (cookie) url.searchParams.set("reason", "ended");
  return clearAccessCookies(NextResponse.redirect(url));
}

export const config = {
  matcher: [
    // Everything except the entry and exit points, the blocked page, and static files that hold no user data.
    "/((?!launch(?:/|$)|leave(?:/|$)|access(?:/|$)|_next/static|_next/image|vendor/|models/|workers/|icon\\.svg$|favicon\\.ico$).*)",
  ],
};
