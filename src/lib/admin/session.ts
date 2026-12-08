import { jwtVerify, SignJWT } from "jose";
import type { Admin } from "./admins.ts";
import { ADMIN_ID } from "./constants.ts";

/** Only the admin pages ever see this cookie. */
export const ADMIN_COOKIE = "admin_session";
export const ADMIN_PATH = "/admin";

const AUDIENCE = "tools-admin";
const MIN_SECRET_LENGTH = 32;
const DEFAULT_HOURS = 8;

export interface AdminSessionConfig {
  key: Uint8Array;
  hours: number;
}

type Env = Record<string, string | undefined>;

/** The signing key and session length, or null when ADMIN_SESSION_SECRET is missing or too short, so sign-in stays off. */
export function readAdminSessionConfig(env: Env = process.env): AdminSessionConfig | null {
  const secret = env.ADMIN_SESSION_SECRET?.trim();
  if (!secret || secret.length < MIN_SECRET_LENGTH) return null;
  const hours = Number(env.ADMIN_SESSION_HOURS);
  return { key: new TextEncoder().encode(secret), hours: Number.isFinite(hours) && hours > 0 && hours <= 72 ? hours : DEFAULT_HOURS };
}

export async function createAdminSession(admin: Admin, { key, hours }: AdminSessionConfig, now?: number): Promise<string> {
  const issued = Math.floor((now ?? Date.now()) / 1000);
  return new SignJWT({ name: admin.username, v: admin.sessionVersion })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(ADMIN_ID)
    .setAudience(AUDIENCE)
    .setIssuedAt(issued)
    .setExpirationTime(issued + hours * 3600)
    .sign(key);
}

export interface AdminSession {
  username: string;
  version: number;
}

/** What a session cookie says, or null if it's missing, forged, for something else or out of date. */
export async function readAdminSessionToken(token: string | undefined, { key }: AdminSessionConfig, now?: number): Promise<AdminSession | null> {
  // No cookie means no clock to read, which keeps this from asking for the time while a page is being prepared in advance.
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key, { algorithms: ["HS256"], audience: AUDIENCE, currentDate: new Date(now ?? Date.now()) });
    if (payload.sub !== ADMIN_ID || typeof payload.name !== "string" || typeof payload.v !== "number") return null;
    return { username: payload.name, version: payload.v };
  } catch {
    return null;
  }
}
