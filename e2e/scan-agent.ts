import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Page } from "@playwright/test";

/**
 * Stands in for the Scan Agent on localhost, so the browser half can be tested without a scanner.
 * It speaks the agent's protocol: /ping, /devices, and /scan returning one JPEG per call.
 * Like the real agent it refuses requests that don't carry the X-Scan-Client header.
 */
export async function stubScanAgent(
  page: Page,
  {
    fail = false,
    scanners = [{ index: 0, name: "Epson DS-1630" }],
    scan,
  }: { fail?: boolean; scanners?: { index: number; name: string }[]; scan?: { bytes: Buffer; type: string } } = {},
) {
  const image = scan?.bytes ?? (await readFile(join(__dirname, "fixtures", "card.jpg")));
  const imageType = scan?.type ?? "image/jpeg";
  const scans: string[] = [];
  const cors = {
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "X-Scan-Client",
    "access-control-allow-methods": "GET, OPTIONS",
  };

  await page.route(
    (url) => /\/(ping|devices|scan)$/.test(url.pathname) && url.port !== new URL(page.url() || "http://x").port,
    async (route) => {
      const request = route.request();
      if (fail) return route.abort();
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
      if (request.headers()["x-scan-client"] !== "web") return route.fulfill({ status: 403, headers: cors, json: { error: "Missing client header" } });
      const { pathname, search } = new URL(request.url());
      if (pathname.endsWith("/ping")) return route.fulfill({ headers: cors, json: { status: "ok", agent: "ScanAgent", version: "test", scannerDetected: scanners.length > 0 } });
      if (pathname.endsWith("/devices")) return route.fulfill({ headers: cors, json: { status: "ok", devices: scanners } });
      scans.push(search);
      return route.fulfill({ headers: cors, contentType: imageType, body: image });
    },
  );
  /** The query string of every scan asked for, so tests can check the settings that were sent. */
  return { scans };
}
