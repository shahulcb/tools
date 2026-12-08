import { SignJWT } from "jose";
import { beforeEach, describe, expect, it } from "vitest";
import {
  authenticate,
  changePassword,
  changeUsername,
  createAdmin,
  currentAdmin,
  LOCK_MINUTES,
  MAX_FAILURES,
  ONLY_ONE_ADMIN,
  recoverPassword,
  resetAdminPassword,
} from "./admins.ts";
import { usernameProblem } from "./constants.ts";
import { createMemoryStore } from "./memory-store.ts";
import { hashPassword, MAX_PASSWORD_LENGTH, passwordProblem, verifyPassword } from "./password.ts";
import { generateRecoveryCode, normaliseRecoveryCode } from "./recovery.ts";
import { createAdminSession, readAdminSessionConfig, readAdminSessionToken } from "./session.ts";
import type { AdminStore } from "./store.ts";

// Hashing is slow on purpose, so these tests are given room.
const SLOW = 60_000;
const SECRET = "a-test-secret-that-is-at-least-32-characters-long";
const GOOD = "correct horse battery staple";
const T0 = 1_700_000_000_000;

describe("passwords", () => {
  it("stores a salted hash, never the password", async () => {
    const first = await hashPassword(GOOD);
    expect(first).not.toContain(GOOD);
    expect(first).toMatch(/^scrypt\$\d+\$\d+\$\d+\$/);
    expect(first).not.toBe(await hashPassword(GOOD));
  }, SLOW);

  it("accepts the right password and refuses a wrong one", async () => {
    const stored = await hashPassword(GOOD);
    expect(await verifyPassword(GOOD, stored)).toBe(true);
    expect(await verifyPassword(`${GOOD}!`, stored)).toBe(false);
    expect(await verifyPassword("", stored)).toBe(false);
  }, SLOW);

  it("never matches a malformed or foreign hash", async () => {
    for (const stored of ["", "plain", "scrypt$1$2", "bcrypt$x$y$z$a$b", "scrypt$0$8$3$AAAA$AAAA", "scrypt$x$8$3$AAAA$AAAA"]) {
      expect(await verifyPassword(GOOD, stored)).toBe(false);
    }
  });

  it("asks for a long enough password with some variety", () => {
    expect(passwordProblem("short")).toMatch(/at least 12/);
    expect(passwordProblem("aaaaaaaaaaaaaaaa")).toMatch(/variety/);
    expect(passwordProblem("a".repeat(MAX_PASSWORD_LENGTH + 1))).toMatch(/at most/);
    expect(passwordProblem(GOOD)).toBeNull();
  });
});

describe("recovery codes", () => {
  it("are 20 characters in four groups, with no look-alike characters", () => {
    for (let i = 0; i < 50; i++) {
      const code = generateRecoveryCode();
      expect(code).toMatch(/^[A-Z2-9]{5}(-[A-Z2-9]{5}){3}$/);
      expect(code).not.toMatch(/[01OIL]/);
    }
  });

  it("are different each time", () => {
    expect(new Set(Array.from({ length: 30 }, generateRecoveryCode)).size).toBe(30);
  });

  it("can be typed in any case, with or without dashes and spaces", () => {
    expect(normaliseRecoveryCode("abcde-fghjk mnpqr-stuvw")).toBe("ABCDEFGHJKMNPQRSTUVW");
  });
});

describe("admin sessions", () => {
  const config = readAdminSessionConfig({ ADMIN_SESSION_SECRET: SECRET })!;
  const admin = { username: "counter", sessionVersion: 3 };

  it("is off without a long enough secret, so sign-in can't be left open", () => {
    expect(readAdminSessionConfig({})).toBeNull();
    expect(readAdminSessionConfig({ ADMIN_SESSION_SECRET: "too-short" })).toBeNull();
    expect(readAdminSessionConfig({ ADMIN_SESSION_SECRET: SECRET })).not.toBeNull();
  });

  it("uses 8 hours unless told otherwise, and ignores silly values", () => {
    expect(readAdminSessionConfig({ ADMIN_SESSION_SECRET: SECRET })!.hours).toBe(8);
    expect(readAdminSessionConfig({ ADMIN_SESSION_SECRET: SECRET, ADMIN_SESSION_HOURS: "2" })!.hours).toBe(2);
    expect(readAdminSessionConfig({ ADMIN_SESSION_SECRET: SECRET, ADMIN_SESSION_HOURS: "100000" })!.hours).toBe(8);
    expect(readAdminSessionConfig({ ADMIN_SESSION_SECRET: SECRET, ADMIN_SESSION_HOURS: "abc" })!.hours).toBe(8);
  });

  it("reads back who it was issued to", async () => {
    expect(await readAdminSessionToken(await createAdminSession(admin, config), config)).toEqual({ username: "counter", version: 3 });
  });

  it("refuses an expired, forged or tampered cookie", async () => {
    const now = Date.now();
    const token = await createAdminSession(admin, config, now);
    expect(await readAdminSessionToken(token, config, now + 8 * 3600_000 + 60_000)).toBeNull();
    const other = readAdminSessionConfig({ ADMIN_SESSION_SECRET: "a-completely-different-secret-of-32-chars-or-more" })!;
    expect(await readAdminSessionToken(token, other)).toBeNull();
    expect(await readAdminSessionToken(`${token.slice(0, -3)}abc`, config)).toBeNull();
    expect(await readAdminSessionToken("not.a.token", config)).toBeNull();
    expect(await readAdminSessionToken(undefined, config)).toBeNull();
  });

  it("refuses a token signed with the right key but meant for something else", async () => {
    const stranger = await new SignJWT({ name: "counter", v: 3 })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject("admin")
      .setAudience("someone-else")
      .setExpirationTime("1h")
      .sign(config.key);
    expect(await readAdminSessionToken(stranger, config)).toBeNull();
  });
});

describe("the one admin", () => {
  let store: AdminStore;
  beforeEach(() => {
    store = createMemoryStore();
  });

  it("is created with a recovery code, and only hashes are kept", async () => {
    const { admin, recoveryCode } = await createAdmin(store, "Counter", GOOD, T0);
    expect(admin).toEqual({ username: "counter", sessionVersion: 1 });
    expect(recoveryCode).toMatch(/^[A-Z2-9]{5}(-[A-Z2-9]{5}){3}$/);
    const stored = JSON.stringify(await store.getAdmin());
    expect(stored).not.toContain(GOOD);
    expect(stored).not.toContain(recoveryCode);
    expect(stored).not.toContain(normaliseRecoveryCode(recoveryCode));
  }, SLOW);

  it("can only ever be one: a second admin is refused, whatever name it has", async () => {
    await createAdmin(store, "counter", GOOD, T0);
    await expect(createAdmin(store, "another", GOOD)).rejects.toThrow(ONLY_ONE_ADMIN);
    await expect(createAdmin(store, "counter", GOOD)).rejects.toThrow(ONLY_ONE_ADMIN);
    expect((await store.getAdmin())!.username).toBe("counter");
  }, SLOW);

  it("holds even when two are made at the same moment", async () => {
    const results = await Promise.allSettled([createAdmin(store, "first", GOOD), createAdmin(store, "second", GOOD)]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((result) => result.status === "rejected")).toHaveLength(1);
  }, SLOW);

  it("refuses a bad name and a weak password", async () => {
    await expect(createAdmin(store, "no spaces", GOOD)).rejects.toThrow(/lowercase/);
    await expect(createAdmin(store, "newadmin", "short")).rejects.toThrow(/at least 12/);
    expect(usernameProblem("ab")).not.toBeNull();
    expect(usernameProblem("ok.name-1")).toBeNull();
    expect(await store.getAdmin()).toBeNull();
  }, SLOW);
});

describe("signing in", () => {
  let store: AdminStore;
  beforeEach(async () => {
    store = createMemoryStore();
    await createAdmin(store, "counter", GOOD, T0);
  }, SLOW);

  it("signs in with the right username and password, whatever the case of the name", async () => {
    expect(await authenticate(store, "  COUNTER ", GOOD, T0)).toMatchObject({ ok: true, admin: { username: "counter" } });
  }, SLOW);

  it("answers the same for a wrong password and a name that doesn't exist", async () => {
    expect(await authenticate(store, "counter", "wrong password here", T0)).toEqual({ ok: false, reason: "invalid" });
    expect(await authenticate(store, "nobody", GOOD, T0)).toEqual({ ok: false, reason: "invalid" });
    expect(await authenticate(store, "counter", "", T0)).toEqual({ ok: false, reason: "invalid" });
    expect(await authenticate(store, "counter", "x".repeat(MAX_PASSWORD_LENGTH + 1), T0)).toEqual({ ok: false, reason: "invalid" });
  }, SLOW);

  it("locks a name after five wrong tries, even for the right password, then lets it back in", async () => {
    for (let i = 1; i < MAX_FAILURES; i++) expect(await authenticate(store, "counter", "nope nope nope", T0 + i)).toEqual({ ok: false, reason: "invalid" });
    expect(await authenticate(store, "counter", "nope nope nope", T0 + 10)).toMatchObject({ ok: false, reason: "locked", retryAfterSeconds: LOCK_MINUTES * 60 });
    expect(await authenticate(store, "counter", GOOD, T0 + 60_000)).toMatchObject({ ok: false, reason: "locked" });
    expect((await authenticate(store, "counter", GOOD, T0 + LOCK_MINUTES * 60_000 + 20)).ok).toBe(true);
  }, SLOW);

  it("locks a name that doesn't exist in the same way, so nobody can tell which name is real", async () => {
    for (let i = 0; i < MAX_FAILURES - 1; i++) await authenticate(store, "ghost", "whatever it is", T0 + i);
    expect(await authenticate(store, "ghost", "whatever it is", T0 + 10)).toMatchObject({ ok: false, reason: "locked" });
  }, SLOW);

  it("starts the count again after a good sign-in", async () => {
    for (let i = 0; i < MAX_FAILURES - 1; i++) await authenticate(store, "counter", "wrong wrong wrong", T0 + i);
    expect((await authenticate(store, "counter", GOOD, T0 + 10)).ok).toBe(true);
    expect(await authenticate(store, "counter", "wrong wrong wrong", T0 + 20)).toEqual({ ok: false, reason: "invalid" });
  }, SLOW);

  it("reports who is signed in, for the session check", async () => {
    expect(await currentAdmin(store)).toEqual({ username: "counter", sessionVersion: 1 });
  });
});

describe("changing the username", () => {
  let store: AdminStore;
  beforeEach(async () => {
    store = createMemoryStore();
    await createAdmin(store, "counter", GOOD, T0);
  }, SLOW);

  it("renames the admin when the current password is right, and the old name stops working", async () => {
    const result = await changeUsername(store, "Shop.Owner", GOOD, T0);
    expect(result).toMatchObject({ ok: true, admin: { username: "shop.owner" } });
    expect(await authenticate(store, "counter", GOOD, T0)).toEqual({ ok: false, reason: "invalid" });
    expect((await authenticate(store, "shop.owner", GOOD, T0)).ok).toBe(true);
  }, SLOW);

  it("keeps the password, and doesn't create a second admin", async () => {
    await changeUsername(store, "renamed", GOOD, T0);
    await expect(createAdmin(store, "counter", GOOD)).rejects.toThrow(ONLY_ONE_ADMIN);
    expect((await store.getAdmin())!.username).toBe("renamed");
  }, SLOW);

  it("refuses a wrong current password, and changes nothing", async () => {
    expect(await changeUsername(store, "renamed", "not the password", T0)).toEqual({ ok: false, reason: "invalid" });
    expect((await store.getAdmin())!.username).toBe("counter");
  }, SLOW);

  it("refuses a bad name, and the name it already has, without asking about the password", async () => {
    expect(await changeUsername(store, "no spaces", GOOD, T0)).toMatchObject({ ok: false, reason: "rejected" });
    expect(await changeUsername(store, "COUNTER", GOOD, T0)).toMatchObject({ ok: false, reason: "rejected", message: expect.stringMatching(/already/) });
  });

  it("counts wrong passwords toward the same lock as signing in", async () => {
    for (let i = 1; i < MAX_FAILURES; i++) await changeUsername(store, "renamed", "wrong wrong wrong", T0 + i);
    expect(await changeUsername(store, "renamed", "wrong wrong wrong", T0 + 10)).toMatchObject({ ok: false, reason: "locked" });
    expect(await authenticate(store, "counter", GOOD, T0 + 20)).toMatchObject({ ok: false, reason: "locked" });
  }, SLOW);
});

describe("forgot password", () => {
  let store: AdminStore;
  let code: string;
  beforeEach(async () => {
    store = createMemoryStore();
    code = (await createAdmin(store, "counter", GOOD, T0)).recoveryCode;
  }, SLOW);

  it("sets a new password with the username and recovery code, ends every session, and gives a new code", async () => {
    const before = (await store.getAdmin())!.sessionVersion;
    const result = await recoverPassword(store, "Counter", code, "a brand new passphrase 42", T0);
    if (!result.ok) throw new Error("expected recovery to work");
    expect(result.recoveryCode).toMatch(/^[A-Z2-9]{5}(-[A-Z2-9]{5}){3}$/);
    expect(result.recoveryCode).not.toBe(code);
    expect((await store.getAdmin())!.sessionVersion).toBe(before + 1);
    expect(await authenticate(store, "counter", GOOD, T0)).toEqual({ ok: false, reason: "invalid" });
    expect((await authenticate(store, "counter", "a brand new passphrase 42", T0)).ok).toBe(true);
  }, SLOW);

  it("accepts the code typed in lower case, without dashes", async () => {
    const result = await recoverPassword(store, "counter", code.toLowerCase().replace(/-/g, " "), "a brand new passphrase 42", T0);
    expect(result.ok).toBe(true);
  }, SLOW);

  it("works once: the old code stops working, and the new one takes its place", async () => {
    const first = await recoverPassword(store, "counter", code, "a brand new passphrase 42", T0);
    if (!first.ok) throw new Error("expected recovery to work");
    expect(await recoverPassword(store, "counter", code, "yet another passphrase 77", T0)).toEqual({ ok: false, reason: "invalid" });
    expect((await recoverPassword(store, "counter", first.recoveryCode, "yet another passphrase 77", T0)).ok).toBe(true);
  }, SLOW);

  it("refuses a wrong code and a wrong username with the same answer, and changes nothing", async () => {
    expect(await recoverPassword(store, "counter", "AAAAA-AAAAA-AAAAA-AAAAA", "a brand new passphrase 42", T0)).toEqual({ ok: false, reason: "invalid" });
    expect(await recoverPassword(store, "someone", code, "a brand new passphrase 42", T0)).toEqual({ ok: false, reason: "invalid" });
    expect((await authenticate(store, "counter", GOOD, T0)).ok).toBe(true);
  }, SLOW);

  it("refuses a weak new password without spending the recovery code", async () => {
    expect(await recoverPassword(store, "counter", code, "short", T0)).toMatchObject({ ok: false, reason: "weak" });
    expect((await recoverPassword(store, "counter", code, "a brand new passphrase 42", T0)).ok).toBe(true);
  }, SLOW);

  it("locks recovery after five wrong tries, even for the right code, then lets it back in", async () => {
    for (let i = 1; i < MAX_FAILURES; i++) await recoverPassword(store, "counter", "AAAAA-AAAAA-AAAAA-AAAAA", "a brand new passphrase 42", T0 + i);
    expect(await recoverPassword(store, "counter", "AAAAA-AAAAA-AAAAA-AAAAA", "a brand new passphrase 42", T0 + 10)).toMatchObject({ ok: false, reason: "locked" });
    expect(await recoverPassword(store, "counter", code, "a brand new passphrase 42", T0 + 60_000)).toMatchObject({ ok: false, reason: "locked" });
    expect((await recoverPassword(store, "counter", code, "a brand new passphrase 42", T0 + LOCK_MINUTES * 60_000 + 20)).ok).toBe(true);
  }, SLOW);

  it("also unlocks a locked sign-in, since the admin has proved who they are", async () => {
    for (let i = 0; i < MAX_FAILURES; i++) await authenticate(store, "counter", "wrong wrong wrong", T0 + i);
    expect(await authenticate(store, "counter", GOOD, T0 + 100)).toMatchObject({ ok: false, reason: "locked" });
    await recoverPassword(store, "counter", code, "a brand new passphrase 42", T0 + 200);
    expect((await authenticate(store, "counter", "a brand new passphrase 42", T0 + 300)).ok).toBe(true);
  }, SLOW);

  it("can be reset from the command line when both password and code are lost", async () => {
    const reset = await resetAdminPassword(store, "a command line passphrase 9");
    expect(reset.username).toBe("counter");
    expect(reset.recoveryCode).not.toBe(code);
    expect(await recoverPassword(store, "counter", code, "a brand new passphrase 42", T0)).toEqual({ ok: false, reason: "invalid" });
    expect((await authenticate(store, "counter", "a command line passphrase 9", T0)).ok).toBe(true);
    await expect(resetAdminPassword(store, "short")).rejects.toThrow(/at least 12/);
    await expect(resetAdminPassword(createMemoryStore(), "a command line passphrase 9")).rejects.toThrow(/no admin/);
  }, SLOW);
});

describe("changing the password", () => {
  let store: AdminStore;
  let code: string;
  const NEW = "a brand new passphrase 42";
  beforeEach(async () => {
    store = createMemoryStore();
    code = (await createAdmin(store, "counter", GOOD, T0)).recoveryCode;
  }, SLOW);

  it("sets the new password when the current one is right, and ends every session", async () => {
    const before = (await store.getAdmin())!.sessionVersion;
    expect(await changePassword(store, GOOD, NEW, T0)).toEqual({ ok: true });
    expect((await store.getAdmin())!.sessionVersion).toBe(before + 1);
    expect(await authenticate(store, "counter", GOOD, T0)).toEqual({ ok: false, reason: "invalid" });
    expect((await authenticate(store, "counter", NEW, T0)).ok).toBe(true);
  }, SLOW);

  it("leaves the recovery code as it was", async () => {
    await changePassword(store, GOOD, NEW, T0);
    expect((await recoverPassword(store, "counter", code, "yet another passphrase 77", T0)).ok).toBe(true);
  }, SLOW);

  it("refuses a wrong current password, and changes nothing", async () => {
    expect(await changePassword(store, "not the password", NEW, T0)).toEqual({ ok: false, reason: "invalid" });
    expect((await authenticate(store, "counter", GOOD, T0)).ok).toBe(true);
    expect((await store.getAdmin())!.sessionVersion).toBe(1);
  }, SLOW);

  it("refuses a weak new password and an unchanged one, without asking about the current password", async () => {
    expect(await changePassword(store, GOOD, "short", T0)).toMatchObject({ ok: false, reason: "rejected", message: expect.stringMatching(/at least 12/) });
    expect(await changePassword(store, GOOD, GOOD, T0)).toMatchObject({ ok: false, reason: "rejected", message: expect.stringMatching(/different/) });
    expect(await changePassword(store, "", NEW, T0)).toEqual({ ok: false, reason: "invalid" });
    expect((await store.getAttempt("login:counter"))).toBeNull();
  });

  it("counts wrong current passwords toward the same lock as signing in", async () => {
    for (let i = 1; i < MAX_FAILURES; i++) await changePassword(store, "wrong wrong wrong", NEW, T0 + i);
    expect(await changePassword(store, "wrong wrong wrong", NEW, T0 + 10)).toMatchObject({ ok: false, reason: "locked" });
    expect(await authenticate(store, "counter", GOOD, T0 + 20)).toMatchObject({ ok: false, reason: "locked" });
  }, SLOW);

  it("starts the count again after it works", async () => {
    for (let i = 1; i < MAX_FAILURES; i++) await changePassword(store, "wrong wrong wrong", NEW, T0 + i);
    expect(await changePassword(store, GOOD, NEW, T0 + 10)).toEqual({ ok: true });
    expect(await store.getAttempt("login:counter")).toBeNull();
  }, SLOW);
});

describe("marking the try that causes a lock", () => {
  it("is set on that try only, so a lock can be written down once", async () => {
    const store = createMemoryStore();
    await createAdmin(store, "counter", GOOD, T0);
    for (let i = 1; i < MAX_FAILURES; i++) await authenticate(store, "counter", "nope nope nope", T0 + i);
    const causing = await authenticate(store, "counter", "nope nope nope", T0 + 10);
    expect(causing).toMatchObject({ ok: false, reason: "locked", fresh: true });
    const during = await authenticate(store, "counter", "nope nope nope", T0 + 20);
    expect(during).toMatchObject({ ok: false, reason: "locked" });
    expect("fresh" in during).toBe(false);
  }, SLOW);
});

describe("the login activity list", () => {
  const entry = (at: number, type: "login_success" | "login_failed" = "login_success", username = "counter") => ({ at, type, username, ip: "203.0.113.7", userAgent: "ua" });

  it("lists the newest first, and stops at the limit", async () => {
    const store = createMemoryStore();
    for (const at of [T0 + 3, T0 + 1, T0 + 5, T0 + 2, T0 + 4]) await store.addActivity(entry(at));
    expect((await store.listActivity(100)).map((item) => item.at)).toEqual([T0 + 5, T0 + 4, T0 + 3, T0 + 2, T0 + 1]);
    expect(await store.listActivity(2)).toHaveLength(2);
  });

  it("starts empty", async () => {
    expect(await createMemoryStore().listActivity(10)).toEqual([]);
  });
});
