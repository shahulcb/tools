import { SignJWT, type JWTPayload } from "jose";

/** Test-only keys, handed to the server by playwright.config.ts. */
export const LAUNCH_SECRET = "e2e-launch-secret-0123456789-abcdefghijkl";
export const SESSION_SECRET = "e2e-session-secret-0123456789-abcdefghijk";
export const BASE_URL = "http://localhost:3100";
export const RETURN_URL = "https://main-site.example/dashboard";

export const TEST_BRAND = {
  sub: "user-42",
  site_name: "Test Centre",
  user_name: "Counter One",
  // Served by the app itself, so the server-side logo fetch works offline.
  logo_url: `${BASE_URL}/icon.svg`,
  return_url: RETURN_URL,
};

export function launchToken(claims: JWTPayload = TEST_BRAND, { lifetime = 60, secret = LAUNCH_SECRET, age = 0 } = {}) {
  const now = Math.floor(Date.now() / 1000) - age;
  return new SignJWT(claims)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt(now)
    .setExpirationTime(now + lifetime)
    .sign(new TextEncoder().encode(secret));
}

/**
 * The admin panel. It needs a real MongoDB, so its tests only run when E2E_MONGODB_URI is set. They work in a database of
 * their own, which is emptied and given a fresh admin before every run, and they never touch any other.
 */
export const E2E_MONGODB_URI = process.env.E2E_MONGODB_URI;
export const ADMIN_SESSION_SECRET = "e2e-admin-session-secret-0123456789-abcdefgh";
export const ADMIN_DATABASE = "tools_e2e";
export const ADMIN_USER = "e2e-admin";
export const ADMIN_PASSWORD = "e2e passphrase for the admin tests";
/** Where the recovery code of the fresh admin is left for the tests that use it. */
export const ADMIN_RECOVERY_FILE = "e2e/.auth/admin-recovery.json";
