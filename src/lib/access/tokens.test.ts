import { exportSPKI, generateKeyPair, SignJWT, type JWTPayload } from "jose";
import { describe, expect, it } from "vitest";
import {
  brandCookieValue,
  createSessionToken,
  readAccess,
  readSessionToken,
  safeNextPath,
  verifyLaunchToken,
  type AccessConfig,
} from "./tokens";

const SECRET = "launch-secret-that-is-at-least-32-characters";
const SESSION = "session-secret-that-is-at-least-32-characters";
const NOW = new Date("2026-11-09T10:00:00Z");
const nowS = NOW.getTime() / 1000;

async function enforced(env: Record<string, string> = {}): Promise<AccessConfig> {
  const access = await readAccess({ LAUNCH_SECRET: SECRET, SESSION_SECRET: SESSION, NODE_ENV: "production", ...env });
  if (access.mode !== "enforced") throw new Error(`expected enforced, got ${access.mode}`);
  return access.config;
}

function sign(claims: JWTPayload, { secret = SECRET, iat = nowS, exp = nowS + 60 } = {}) {
  return new SignJWT(claims)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt(iat)
    .setExpirationTime(exp)
    .sign(new TextEncoder().encode(secret));
}

describe("readAccess", () => {
  it("lets everyone in during development when no keys are set", async () => {
    expect((await readAccess({ NODE_ENV: "development" })).mode).toBe("open");
  });

  it("blocks everyone in production when no keys are set", async () => {
    expect((await readAccess({ NODE_ENV: "production" })).mode).toBe("misconfigured");
  });

  it("refuses short secrets", async () => {
    expect((await readAccess({ LAUNCH_SECRET: "short", SESSION_SECRET: SESSION })).mode).toBe("misconfigured");
    expect((await readAccess({ LAUNCH_SECRET: SECRET, SESSION_SECRET: "short" })).mode).toBe("misconfigured");
  });
});

describe("verifyLaunchToken", () => {
  it("accepts a fresh token and keeps the branding", async () => {
    const token = await sign({
      sub: "42",
      site_name: "  Akshaya   Centre ",
      user_name: "Operator",
      logo_url: "https://main.example/logo.png",
      return_url: "https://main.example/dashboard",
    });
    expect(await verifyLaunchToken(token, await enforced(), NOW)).toEqual({
      ok: true,
      session: {
        sub: "42",
        siteName: "Akshaya Centre",
        userName: "Operator",
        logoUrl: "https://main.example/logo.png",
        returnUrl: "https://main.example/dashboard",
      },
    });
  });

  it("drops links that aren't web addresses", async () => {
    const token = await sign({ logo_url: "javascript:alert(1)", return_url: "data:text/html,hi" });
    const result = await verifyLaunchToken(token, await enforced(), NOW);
    expect(result.ok && result.session).toEqual({});
  });

  it("rejects an expired token as expired", async () => {
    const token = await sign({}, { iat: nowS - 300, exp: nowS - 120 });
    expect(await verifyLaunchToken(token, await enforced(), NOW)).toEqual({ ok: false, reason: "expired" });
  });

  it("allows a little clock difference between the two servers", async () => {
    const token = await sign({}, { iat: nowS - 80, exp: nowS - 10 });
    expect((await verifyLaunchToken(token, await enforced(), NOW)).ok).toBe(true);
  });

  it("rejects a token signed with another secret", async () => {
    const token = await sign({}, { secret: "some-other-secret-that-is-32-characters-long" });
    expect(await verifyLaunchToken(token, await enforced(), NOW)).toEqual({ ok: false, reason: "invalid" });
  });

  it("rejects an unsigned token", async () => {
    const body = Buffer.from(JSON.stringify({ exp: nowS + 60 })).toString("base64url");
    const token = `${Buffer.from('{"alg":"none"}').toString("base64url")}.${body}.`;
    expect((await verifyLaunchToken(token, await enforced(), NOW)).ok).toBe(false);
  });

  it("rejects tokens that last too long or never expire", async () => {
    const config = await enforced();
    expect((await verifyLaunchToken(await sign({}, { exp: nowS + 3600 }), config, NOW)).ok).toBe(false);
    const forever = await new SignJWT({}).setProtectedHeader({ alg: "HS256" }).sign(new TextEncoder().encode(SECRET));
    expect((await verifyLaunchToken(forever, config, NOW)).ok).toBe(false);
  });

  it("checks issuer and audience when they are configured", async () => {
    const config = await enforced({ LAUNCH_ISSUER: "main-site", LAUNCH_AUDIENCE: "tools" });
    expect((await verifyLaunchToken(await sign({}), config, NOW)).ok).toBe(false);
    expect((await verifyLaunchToken(await sign({ iss: "main-site", aud: "tools" }), config, NOW)).ok).toBe(true);
  });

  it("accepts a token signed with the main site's private key", async () => {
    const { publicKey, privateKey } = await generateKeyPair("RS256");
    const config = await enforced({ LAUNCH_SECRET: "", LAUNCH_PUBLIC_KEY: await exportSPKI(publicKey) });
    const token = await new SignJWT({ site_name: "Main" })
      .setProtectedHeader({ alg: "RS256" })
      .setIssuedAt(nowS)
      .setExpirationTime(nowS + 60)
      .sign(privateKey);
    expect(await verifyLaunchToken(token, config, NOW)).toEqual({ ok: true, session: { siteName: "Main" } });
  });
});

describe("session", () => {
  it("round-trips and expires after the configured hours", async () => {
    const config = await enforced({ SESSION_HOURS: "2" });
    const token = await createSessionToken({ sub: "42", siteName: "Main" }, config, NOW);
    expect(await readSessionToken(token, config, NOW)).toEqual({ sub: "42", siteName: "Main" });
    expect(await readSessionToken(token, config, new Date(NOW.getTime() + 2.1 * 3600_000))).toBeNull();
  });

  it("can't be forged with the launch secret", async () => {
    const config = await enforced();
    const forged = await sign({ siteName: "Fake" }, { exp: nowS + 3600 });
    expect(await readSessionToken(forged, config, NOW)).toBeNull();
  });

  it("gives the page only the name, user and whether there is a logo", () => {
    const value = JSON.parse(
      brandCookieValue({ sub: "42", siteName: "Main", logoUrl: "https://x/l.png", returnUrl: "https://x" }, NOW),
    );
    expect(value).toEqual({ n: "Main", l: 1, v: nowS });
  });
});

describe("safeNextPath", () => {
  it("only allows paths on this site", () => {
    expect(safeNextPath("/pdf-manager/merge")).toBe("/pdf-manager/merge");
    expect(safeNextPath("//evil.example")).toBe("/");
    expect(safeNextPath("/\\evil.example")).toBe("/");
    expect(safeNextPath("https://evil.example")).toBe("/");
    expect(safeNextPath(null)).toBe("/");
  });
});

describe("ALLOW_PUBLIC_ACCESS", () => {
  it("opens the tools in production when set deliberately", async () => {
    const access = await readAccess({ NODE_ENV: "production", ALLOW_PUBLIC_ACCESS: "true" });
    expect(access.mode).toBe("open");
  });

  it("wins over configured secrets, so the switch is never ambiguous", async () => {
    const access = await readAccess({
      NODE_ENV: "production",
      ALLOW_PUBLIC_ACCESS: "true",
      LAUNCH_SECRET: SECRET,
      SESSION_SECRET: SESSION,
    });
    expect(access.mode).toBe("open");
  });

  it("stays shut for anything other than exactly true", async () => {
    for (const value of ["", "false", "1", "yes", "TRUE"]) {
      const access = await readAccess({ NODE_ENV: "production", ALLOW_PUBLIC_ACCESS: value });
      expect(access.mode).toBe("misconfigured");
    }
  });
});
