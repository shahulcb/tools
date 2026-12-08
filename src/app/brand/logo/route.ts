import { connection, NextResponse, type NextRequest } from "next/server";
import { sessionFrom } from "@/lib/access/server";

const MAX_BYTES = 1024 * 1024;

/**
 * Serves the main website's logo from this site. The browser then never contacts another server,
 * which keeps the promise that customer files and activity stay on this device.
 */
export async function GET(request: NextRequest) {
  // Depends on who is asking, so never prerender it at build time.
  await connection();
  const session = await sessionFrom(request);
  if (!session?.logoUrl) return new NextResponse(null, { status: 404 });

  try {
    const upstream = await fetch(session.logoUrl, { signal: AbortSignal.timeout(5000), redirect: "follow" });
    const type = upstream.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ?? "";
    if (!upstream.ok || !type.startsWith("image/")) return new NextResponse(null, { status: 502 });
    const body = await upstream.arrayBuffer();
    if (body.byteLength > MAX_BYTES) return new NextResponse(null, { status: 502 });

    return new NextResponse(body, {
      headers: {
        "content-type": type,
        "cache-control": "private, max-age=86400",
        "x-content-type-options": "nosniff",
        // An SVG logo opened directly can't run scripts on this site.
        "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      },
    });
  } catch {
    return new NextResponse(null, { status: 502 });
  }
}
