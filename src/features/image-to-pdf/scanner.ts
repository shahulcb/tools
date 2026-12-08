/**
 * Talks to the Scan Agent: a small PowerShell helper installed on the counter PC (see /agent)
 * that drives the scanner through Windows WIA and serves it on 127.0.0.1. Browsers have no
 * scanner API, so a helper like this is the only way a web page can reach one.
 *
 * Every request carries `X-Scan-Client: web`. The agent refuses requests without it, which
 * stops other websites from triggering scans with a plain <img> or no-cors request.
 *
 *   GET /ping     -> { status: "ok", agent, version, scannerDetected }
 *   GET /devices  -> { devices: [{ index, name }] }
 *   GET /scan?dpi=300&color=color|gray|bw&deviceIndex=0&save=1  -> the scanned JPEG
 */

export interface ScannerSettings {
  /** The agent's base address, for example http://127.0.0.1:17654 */
  address: string;
  /** The scanner's index in the agent's /devices list, as text. Empty means the first one. */
  scanner: string;
  dpi: number;
  colour: "colour" | "grey" | "bw";
  /** Also keep a copy of each scan in this computer's Pictures folder. */
  saveCopy: boolean;
}

export interface ScannerDevice {
  id: string;
  name: string;
}

const STORAGE_KEY = "image-to-pdf.scanner.v2";
const CLIENT_HEADER = { "X-Scan-Client": "web" };
/** A scan can take a while, especially at high resolution. */
const TIMEOUT_MS = 180_000;
/** A probe has to be quick. */
const PROBE_MS = 2500;
/** Listing devices makes the agent connect to each scanner, which can be slow. */
const DEVICES_MS = 20_000;

/** Where the agent listens. Scanner settings is only there for an agent on another port. */
export const CANDIDATE_ADDRESSES = ["http://127.0.0.1:17654"];

/** The scan agent installer, zipped on demand with this site's address inside so it needs no setup. */
export const AGENT_DOWNLOAD = "/agent/download";

export const DEFAULT_SETTINGS: ScannerSettings = {
  address: CANDIDATE_ADDRESSES[0],
  scanner: "",
  dpi: 300,
  colour: "colour",
  saveCopy: false,
};

export function loadSettings(): ScannerSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as Partial<ScannerSettings> | null;
    if (!saved) return DEFAULT_SETTINGS;
    return {
      address: typeof saved.address === "string" && saved.address ? saved.address : DEFAULT_SETTINGS.address,
      scanner: typeof saved.scanner === "string" ? saved.scanner : "",
      dpi: Number.isFinite(saved.dpi) ? Number(saved.dpi) : DEFAULT_SETTINGS.dpi,
      colour: saved.colour === "grey" || saved.colour === "bw" ? saved.colour : "colour",
      saveCopy: saved.saveCopy === true,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: ScannerSettings): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    return true;
  } catch {
    return false;
  }
}

/** Trims a trailing slash so `${base}/scan` never doubles up. */
function base(address: string) {
  return address.trim().replace(/\/+$/, "");
}

class AgentError extends Error {}

/** Fetches from the agent. Non-2xx answers become errors that carry the agent's own message. */
async function request(url: string, timeout: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(url, { headers: CLIENT_HEADER, signal: controller.signal });
    if (!response.ok) {
      let message = `The agent answered ${response.status}.`;
      try {
        const body = (await response.json()) as { error?: unknown };
        if (typeof body.error === "string" && body.error) message = body.error;
      } catch {
        // Not JSON; keep the generic message.
      }
      throw new AgentError(message);
    }
    return response;
  } finally {
    clearTimeout(timer);
  }
}

/** Asks the agent which scanners it can see. Throws with a readable reason when it can't be reached. */
export async function listScanners(address: string): Promise<ScannerDevice[]> {
  let body: unknown;
  try {
    body = await (await request(`${base(address)}/devices`, DEVICES_MS)).json();
  } catch (error) {
    if (error instanceof AgentError) throw error;
    if (error instanceof DOMException && error.name === "AbortError") throw new Error("The agent didn't answer in time.");
    throw new Error("Couldn't reach the scan agent. Check it's running and that the address is right.");
  }
  const found = (body as { devices?: unknown })?.devices;
  if (!Array.isArray(found)) return [];
  return found.flatMap((item) => {
    const device = item as { index?: unknown; name?: unknown };
    if (typeof device.index !== "number") return [];
    return [{ id: String(device.index), name: typeof device.name === "string" && device.name ? device.name : `Scanner ${device.index + 1}` }];
  });
}

function toDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Couldn't read the scanned picture."));
    reader.readAsDataURL(blob);
  });
}

/** Scans, and returns the page as a data URL. This agent scans the flatbed, one page per call. */
export async function scanPages(settings: ScannerSettings): Promise<string[]> {
  const index = Number.parseInt(settings.scanner, 10);
  const query = new URLSearchParams({
    dpi: String(settings.dpi),
    color: settings.colour === "colour" ? "color" : settings.colour === "grey" ? "gray" : "bw",
    deviceIndex: String(Number.isFinite(index) && index >= 0 ? index : 0),
    ...(settings.saveCopy ? { save: "1" } : {}),
  });
  let blob: Blob;
  try {
    blob = await (await request(`${base(settings.address)}/scan?${query}`, TIMEOUT_MS)).blob();
  } catch (error) {
    if (error instanceof AgentError) throw error;
    if (error instanceof DOMException && error.name === "AbortError") throw new Error("The scan took too long and was stopped.");
    throw new Error("Couldn't reach the scan agent. Check it's running and that the address is right.");
  }
  if (blob.size === 0) throw new Error("The agent returned no pages. Check the document is on the scanner glass.");
  return [await toDataUrl(blob)];
}

/** True when the Scan Agent answers /ping at this address. */
async function reachable(address: string): Promise<boolean> {
  try {
    const body = (await (await request(`${base(address)}/ping`, PROBE_MS)).json()) as { status?: unknown };
    return body.status === "ok";
  } catch {
    return false;
  }
}

/**
 * Finds the scan agent without anyone configuring it: the saved address first, then the usual
 * port. Returns null when nothing answers, which means no agent is installed or running.
 */
export async function findAgent(preferred?: string): Promise<string | null> {
  const candidates = [...new Set([preferred?.trim(), ...CANDIDATE_ADDRESSES].filter(Boolean) as string[])];
  for (const address of candidates) {
    if (await reachable(address)) return address;
  }
  return null;
}
