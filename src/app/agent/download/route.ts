import { strToU8, zipSync } from "fflate";
import { connection, NextResponse, type NextRequest } from "next/server";
import files from "@/features/image-to-pdf/agent-files.generated.json";

/**
 * The scan agent as a zip, with this site's address written into origins.txt so the agent
 * accepts this site straight after install. The person installing types nothing.
 */
export async function GET(request: NextRequest) {
  // The address depends on who is asking, so never prerender it at build time.
  await connection();

  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? request.nextUrl.host;
  const proto = request.headers.get("x-forwarded-proto")?.split(",")[0].trim() ?? request.nextUrl.protocol.replace(":", "");
  const origin = `${proto}://${host}`;

  const entries: Record<string, Uint8Array> = {};
  for (const [name, text] of Object.entries(files as Record<string, string>)) entries[`ScanAgent/${name}`] = strToU8(text);
  entries["ScanAgent/origins.txt"] = strToU8(`# Websites allowed to use the scan agent, one per line.\r\n${origin}\r\n`);

  return new NextResponse(zipSync(entries, { level: 9 }).slice().buffer as ArrayBuffer, {
    headers: {
      "content-type": "application/zip",
      "content-disposition": 'attachment; filename="ScanAgent.zip"',
      "cache-control": "private, no-store",
    },
  });
}
