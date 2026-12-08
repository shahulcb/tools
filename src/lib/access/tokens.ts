import { errors, importSPKI, jwtVerify, SignJWT, type CryptoKey, type JWTPayload } from "jose";
/**
 * Access control for opening the tools only from the main website.
 *
 * The main website sends the user to /launch with a short-lived signed JWT (the "launch token").
 * We check it, then issue our own session cookie, so nothing is stored on the server.
 * The contract the main website follows is in docs/main-site-integration.md.
 */

import type { BrandCookie } from "./shared";

export { BRAND_COOKIE, SESSION_COOKIE, type BrandCookie } from "./shared";

/** A launch token is a one-time hand-off, so it must not live longer than this. */
export const MAX_LAUNCH_LIFETIME_S = 600;
const CLOCK_TOLERANCE_S = 30;
const MAX_TEXT = 80;

export type Session = {
  /** The main website's user id, if it sent one. */
  sub?: string;
  siteName?: string;
  userName?: string;
  logoUrl?: string;
  returnUrl?: string;
};

export type AccessConfig = {
  launchKey: Uint8Array | CryptoKey;
  launchAlgorithms: string[];
  issuer?: string;
  audience?: string;
  sessionKey: Uint8Array;
  sessionHours: number;
  mainSiteUrl?: string;
};

/**
 * - `enforced`: only people sent by the main website get in.
 * - `open`: development without keys configured, so local work isn't blocked.
 * - `misconfigured`: production without keys. Everyone is blocked rather than let in.
 */
export type Access =
  | { mode: "enforced"; config: AccessConfig }
  | { mode: "open"; mainSiteUrl?: string }
  | { mode: "misconfigured"; problem: string; mainSiteUrl?: string };

type Env = Record<string, string | undefined>;

const encoder = new TextEncoder();
let cachedPublicKey: { pem: string; alg: string; key: Promise<CryptoKey> } | undefined;

export async function readAccess(env: Env = process.env): Promise<Access> {
  const mainSiteUrl = httpUrl(env.MAIN_SITE_URL);
  const secret = env.LAUNCH_SECRET?.trim();
  const pem = env.LAUNCH_PUBLIC_KEY?.trim().replace(/\\n/g, "\n");
  const sessionSecret = env.SESSION_SECRET?.trim();

  // An explicit opt-out, for running the tools before the main website signs launch tokens.
  // It has to be set deliberately, so a deployment is never left open by forgetting a secret.
  if (env.ALLOW_PUBLIC_ACCESS?.trim() === "true") return { mode: "open", mainSiteUrl };

  if (!secret && !pem) {
    if (env.NODE_ENV === "production") {
      return { mode: "misconfigured", problem: "Set LAUNCH_SECRET or LAUNCH_PUBLIC_KEY.", mainSiteUrl };
    }
    return { mode: "open", mainSiteUrl };
  }
  if (!sessionSecret || sessionSecret.length < 32) {
    return { mode: "misconfigured", problem: "SESSION_SECRET must be at least 32 characters.", mainSiteUrl };
  }
  if (secret && secret.length < 32) {
    return { mode: "misconfigured", problem: "LAUNCH_SECRET must be at least 32 characters.", mainSiteUrl };
  }

  let launchKey: Uint8Array | CryptoKey;
  let launchAlgorithms: string[];
  if (pem) {
    const alg = env.LAUNCH_ALG?.trim() || "RS256";
    if (cachedPublicKey?.pem !== pem || cachedPublicKey.alg !== alg) {
      cachedPublicKey = { pem, alg, key: importSPKI(pem, alg) };
    }
    try {
      launchKey = await cachedPublicKey.key;
    } catch {
      cachedPublicKey = undefined;
      return { mode: "misconfigured", problem: `LAUNCH_PUBLIC_KEY isn't a valid ${alg} public key.`, mainSiteUrl };
    }
    launchAlgorithms = [alg];
  } else {
    launchKey = encoder.encode(secret);
    launchAlgorithms = ["HS256"];
  }

  const hours = Number(env.SESSION_HOURS ?? 8);
  return {
    mode: "enforced",
    config: {
      launchKey,
      launchAlgorithms,
      issuer: env.LAUNCH_ISSUER?.trim() || undefined,
      audience: env.LAUNCH_AUDIENCE?.trim() || undefined,
      sessionKey: encoder.encode(sessionSecret),
      sessionHours: Number.isFinite(hours) && hours > 0 ? Math.min(hours, 24 * 7) : 8,
      mainSiteUrl,
    },
  };
}

export type LaunchResult = { ok: true; session: Session } | { ok: false; reason: "expired" | "invalid" };

export async function verifyLaunchToken(
  token: string,
  config: AccessConfig,
  now: Date = new Date(),
): Promise<LaunchResult> {
  let payload: JWTPayload;
  try {
    ({ payload } = await jwtVerify(token, config.launchKey, {
      algorithms: config.launchAlgorithms,
      issuer: config.issuer,
      audience: config.audience,
      requiredClaims: ["exp"],
      clockTolerance: CLOCK_TOLERANCE_S,
      currentDate: now,
    }));
  } catch (error) {
    return { ok: false, reason: error instanceof errors.JWTExpired ? "expired" : "invalid" };
  }

  // A long-lived launch token is as good as a password if it leaks, so refuse those.
  const issuedAt = typeof payload.iat === "number" ? payload.iat : Math.floor(now.getTime() / 1000);
  if (payload.exp! - issuedAt > MAX_LAUNCH_LIFETIME_S) return { ok: false, reason: "invalid" };

  return {
    ok: true,
    session: {
      sub: text(payload.sub),
      siteName: text(payload.site_name),
      userName: text(payload.user_name),
      logoUrl: httpUrl(payload.logo_url),
      returnUrl: httpUrl(payload.return_url),
    },
  };
}

export async function createSessionToken(session: Session, config: AccessConfig, now: Date = new Date()) {
  const issuedAt = Math.floor(now.getTime() / 1000);
  return new SignJWT({ ...session })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt(issuedAt)
    .setExpirationTime(issuedAt + config.sessionHours * 3600)
    .sign(config.sessionKey);
}

export async function readSessionToken(
  token: string | undefined,
  config: AccessConfig,
  now: Date = new Date(),
): Promise<Session | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, config.sessionKey, { algorithms: ["HS256"], currentDate: now });
    return {
      sub: text(payload.sub),
      siteName: text(payload.siteName),
      userName: text(payload.userName),
      logoUrl: httpUrl(payload.logoUrl),
      returnUrl: httpUrl(payload.returnUrl),
    };
  } catch {
    return null;
  }
}

export function brandCookieValue(session: Session, now: Date = new Date()): string {
  const value: BrandCookie = { v: Math.floor(now.getTime() / 1000) };
  if (session.siteName) value.n = session.siteName;
  if (session.userName) value.u = session.userName;
  if (session.logoUrl) value.l = 1;
  return JSON.stringify(value);
}

/** Only same-site paths, so /launch can't be used to bounce people to another site. */
export function safeNextPath(value: unknown): string {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) {
    return "/";
  }
  return value;
}

function text(value: unknown): string | undefined {
  if (typeof value !== "string" && typeof value !== "number") return undefined;
  const trimmed = String(value).replace(/\s+/g, " ").trim().slice(0, MAX_TEXT);
  return trimmed || undefined;
}

function httpUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : undefined;
  } catch {
    return undefined;
  }
}
