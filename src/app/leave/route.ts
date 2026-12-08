import { connection, NextResponse, type NextRequest } from "next/server";
import { sessionFrom } from "@/lib/access/server";
import { readAccess } from "@/lib/access/tokens";

/** "Back to the main website": the return URL from the launch token, else MAIN_SITE_URL. */
export async function GET(request: NextRequest) {
  // Depends on who is asking, so never prerender it at build time.
  await connection();
  const session = await sessionFrom(request);
  const access = await readAccess();
  const fallback = access.mode === "enforced" ? access.config.mainSiteUrl : access.mainSiteUrl;
  const target = session?.returnUrl ?? fallback;
  if (!target) return NextResponse.redirect(new URL("/access", request.url), 303);
  return NextResponse.redirect(target, 303);
}
