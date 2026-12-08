// Fake agent for developing the web app on a machine without a scanner (or without Windows).
// Same endpoints and header rules as ScanAgent.ps1:  node agent/dev-mock.cjs
const http = require("node:http");
const PORT = 17654;
const PIXEL = Buffer.from(
  "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=",
  "base64",
);
const json = (res, code, body, h) => { res.writeHead(code, { "Content-Type": "application/json", ...h }); res.end(JSON.stringify(body)); };

http.createServer((req, res) => {
  const origin = req.headers.origin;
  const cors = {};
  if (origin) {
    let local = false;
    try { local = ["localhost", "127.0.0.1"].includes(new URL(origin).hostname); } catch {}
    if (!local) return json(res, 403, { error: "Origin not allowed" });
    Object.assign(cors, {
      "Access-Control-Allow-Origin": origin, Vary: "Origin",
      "Access-Control-Allow-Private-Network": "true", "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "X-Scan-Client", "Access-Control-Expose-Headers": "X-Saved-Path, X-Area-Applied, X-Agent-Version",
    });
  }
  if (req.method === "OPTIONS") { res.writeHead(204, cors); return res.end(); }
  if (req.headers["x-scan-client"] !== "web") return json(res, 403, { error: "Missing client header" }, cors);
  const { pathname } = new URL(req.url, "http://x");
  if (pathname === "/ping") return json(res, 200, { status: "ok", agent: "ScanAgent", version: "2.0.0-mock", scannerDetected: true }, cors);
  if (pathname === "/devices") return json(res, 200, { status: "ok", devices: [{ index: 0, name: "Mock scanner" }] }, cors);
  if (pathname === "/scan") {
    return setTimeout(() => { res.writeHead(200, { "Content-Type": "image/jpeg", ...cors }); res.end(PIXEL); }, 1500);
  }
  return json(res, 404, { error: "Not found" }, cors);
}).listen(PORT, "127.0.0.1", () => console.log(`Mock scan agent on http://127.0.0.1:${PORT}`));
