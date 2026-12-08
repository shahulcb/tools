import { normaliseUsername, usernameProblem } from "./constants.ts";
import { hashPassword, MAX_PASSWORD_LENGTH, passwordProblem, verifyPassword } from "./password.ts";
import { generateRecoveryCode, normaliseRecoveryCode } from "./recovery.ts";
import type { AdminStore } from "./store.ts";

export { usernameProblem };

/** Who is signed in. `sessionVersion` changes when the password does, which ends every session already open. */
export interface Admin {
  username: string;
  sessionVersion: number;
}

/** After this many wrong tries, the name (or recovery) is locked for a while. */
export const MAX_FAILURES = 5;
export const LOCK_MINUTES = 15;
const LOCK_MS = LOCK_MINUTES * 60_000;

export const ONLY_ONE_ADMIN = "An admin already exists. There can only be one.";

/** `fresh` is true for the try that caused the lock, so it can be recorded once and not on every try after it. */
export type Locked = { ok: false; reason: "locked"; retryAfterSeconds: number; fresh?: true };
export type LoginResult = { ok: true; admin: Admin } | { ok: false; reason: "invalid" } | Locked;
export type ChangeUsernameResult =
  | { ok: true; admin: Admin }
  | { ok: false; reason: "invalid" }
  | { ok: false; reason: "rejected"; message: string }
  | Locked;
export type ChangePasswordResult =
  | { ok: true }
  | { ok: false; reason: "invalid" }
  | { ok: false; reason: "rejected"; message: string }
  | Locked;
export type RecoverResult =
  | { ok: true; recoveryCode: string }
  | { ok: false; reason: "invalid" }
  | { ok: false; reason: "weak"; message: string }
  | Locked;

// A hash to check against when there is nothing real to check, so a wrong name takes as long as a wrong password.
let decoy: Promise<string> | undefined;
const decoyHash = () => (decoy ??= hashPassword("not-a-real-password-just-a-decoy"));

/** Wrong tries are counted per key: one for each name typed at sign-in (real or not), and one for recovery. */
const loginKey = (username: string) => `login:${username}`;
const RECOVERY_KEY = "recovery";

/** Seconds left on a lock, or null when not locked. A lock that has run out starts the count again. */
async function lockedFor(store: AdminStore, key: string, now: number): Promise<number | null> {
  const attempt = await store.getAttempt(key);
  if (!attempt || attempt.lockedUntil === 0) return null;
  if (attempt.lockedUntil > now) return Math.ceil((attempt.lockedUntil - now) / 1000);
  await store.clearAttempt(key);
  return null;
}

/** Counts a wrong try. The fifth locks the key. */
async function countFailure(store: AdminStore, key: string, now: number): Promise<Locked | null> {
  if ((await store.addFailure(key, now)) < MAX_FAILURES) return null;
  await store.lock(key, now + LOCK_MS);
  return { ok: false, reason: "locked", retryAfterSeconds: LOCK_MS / 1000, fresh: true };
}

/** Creates the one admin. Returns the recovery code, which is shown once and never kept. */
export async function createAdmin(store: AdminStore, rawUsername: string, password: string, now = Date.now()) {
  const username = normaliseUsername(rawUsername);
  const problem = usernameProblem(username) ?? passwordProblem(password);
  if (problem) throw new Error(problem);
  if (await store.getAdmin()) throw new Error(ONLY_ONE_ADMIN);
  const recoveryCode = generateRecoveryCode();
  const stored = await store.insertAdmin({
    username,
    passwordHash: await hashPassword(password),
    recoveryHash: await hashPassword(normaliseRecoveryCode(recoveryCode)),
    sessionVersion: 1,
    createdAt: now,
    lastLoginAt: null,
  });
  if (!stored) throw new Error(ONLY_ONE_ADMIN);
  return { admin: { username, sessionVersion: 1 } satisfies Admin, recoveryCode };
}

/** The admin as the session sees it, or null when there is none. */
export async function currentAdmin(store: AdminStore): Promise<Admin | null> {
  const admin = await store.getAdmin();
  return admin && { username: admin.username, sessionVersion: admin.sessionVersion };
}

/**
 * Checks a username and password. The answer for a wrong name and a wrong password is the same, takes about as long,
 * and counts the same, so nobody can find out which name is real. Five wrong tries lock that name for 15 minutes.
 */
export async function authenticate(store: AdminStore, rawUsername: string, password: string, now = Date.now()): Promise<LoginResult> {
  const username = normaliseUsername(rawUsername).slice(0, 64);
  if (password.length === 0 || password.length > MAX_PASSWORD_LENGTH) return { ok: false, reason: "invalid" };
  const key = loginKey(username);

  const wait = await lockedFor(store, key, now);
  if (wait !== null) return { ok: false, reason: "locked", retryAfterSeconds: wait };

  const admin = await store.getAdmin();
  const known = admin !== null && admin.username === username;
  const matches = await verifyPassword(password, known ? admin.passwordHash : await decoyHash());
  if (known && matches) {
    await store.clearAttempt(key);
    await store.updateAdmin({ lastLoginAt: now });
    return { ok: true, admin: { username: admin.username, sessionVersion: admin.sessionVersion } };
  }
  return (await countFailure(store, key, now)) ?? { ok: false, reason: "invalid" };
}

/**
 * Renames the admin. It asks for the current password again, so a stranger at an unlocked screen can't take the
 * account over, and wrong passwords count toward the same lock as signing in.
 */
export async function changeUsername(store: AdminStore, rawNewUsername: string, currentPassword: string, now = Date.now()): Promise<ChangeUsernameResult> {
  const admin = await store.getAdmin();
  if (!admin) return { ok: false, reason: "invalid" };
  const username = normaliseUsername(rawNewUsername);
  const problem = usernameProblem(username);
  if (problem) return { ok: false, reason: "rejected", message: problem };
  if (username === admin.username) return { ok: false, reason: "rejected", message: "That is already your username." };
  if (currentPassword.length === 0 || currentPassword.length > MAX_PASSWORD_LENGTH) return { ok: false, reason: "invalid" };

  const key = loginKey(admin.username);
  const wait = await lockedFor(store, key, now);
  if (wait !== null) return { ok: false, reason: "locked", retryAfterSeconds: wait };

  if (!(await verifyPassword(currentPassword, admin.passwordHash))) {
    return (await countFailure(store, key, now)) ?? { ok: false, reason: "invalid" };
  }
  await store.clearAttempt(key);
  await store.updateAdmin({ username });
  return { ok: true, admin: { username, sessionVersion: admin.sessionVersion } };
}

/**
 * Sets a new password. It asks for the current one again, refuses a weak or unchanged one, and ends every session,
 * this one included, so the admin has to sign in again with the new password. The recovery code stays as it is.
 * Wrong current passwords count toward the same lock as signing in.
 */
export async function changePassword(store: AdminStore, currentPassword: string, newPassword: string, now = Date.now()): Promise<ChangePasswordResult> {
  const admin = await store.getAdmin();
  if (!admin) return { ok: false, reason: "invalid" };
  const weak = passwordProblem(newPassword);
  if (weak) return { ok: false, reason: "rejected", message: weak };
  if (newPassword === currentPassword) return { ok: false, reason: "rejected", message: "Choose a password different from your current one." };
  if (currentPassword.length === 0 || currentPassword.length > MAX_PASSWORD_LENGTH) return { ok: false, reason: "invalid" };

  const key = loginKey(admin.username);
  const wait = await lockedFor(store, key, now);
  if (wait !== null) return { ok: false, reason: "locked", retryAfterSeconds: wait };

  if (!(await verifyPassword(currentPassword, admin.passwordHash))) {
    return (await countFailure(store, key, now)) ?? { ok: false, reason: "invalid" };
  }
  await store.updateAdmin({ passwordHash: await hashPassword(newPassword) }, true);
  await store.clearAttempt(key);
  return { ok: true };
}

/**
 * The way back in after a forgotten password: the username and the recovery code written down when the admin was
 * created. It sets the new password, signs the admin out everywhere, and replaces the recovery code, which is
 * returned once. Wrong tries lock recovery for 15 minutes.
 */
export async function recoverPassword(
  store: AdminStore,
  rawUsername: string,
  recoveryCode: string,
  newPassword: string,
  now = Date.now(),
): Promise<RecoverResult> {
  const weak = passwordProblem(newPassword);
  if (weak) return { ok: false, reason: "weak", message: weak };

  const wait = await lockedFor(store, RECOVERY_KEY, now);
  if (wait !== null) return { ok: false, reason: "locked", retryAfterSeconds: wait };

  const admin = await store.getAdmin();
  const username = normaliseUsername(rawUsername).slice(0, 64);
  const code = normaliseRecoveryCode(recoveryCode).slice(0, 64);
  const known = admin !== null && admin.username === username;
  const matches = await verifyPassword(code, known ? admin.recoveryHash : await decoyHash());
  if (!known || !matches) return (await countFailure(store, RECOVERY_KEY, now)) ?? { ok: false, reason: "invalid" };

  const next = await setNewCredentials(store, newPassword);
  await store.clearAttempt(RECOVERY_KEY);
  await store.clearAttempt(loginKey(admin.username));
  return { ok: true, recoveryCode: next };
}

/** Sets a new password and a new recovery code, and ends every session. Returns the code, shown once. */
async function setNewCredentials(store: AdminStore, password: string): Promise<string> {
  const recoveryCode = generateRecoveryCode();
  await store.updateAdmin(
    { passwordHash: await hashPassword(password), recoveryHash: await hashPassword(normaliseRecoveryCode(recoveryCode)) },
    true,
  );
  return recoveryCode;
}

/** For the command line, when both the password and the recovery code are lost. */
export async function resetAdminPassword(store: AdminStore, password: string): Promise<{ username: string; recoveryCode: string }> {
  const problem = passwordProblem(password);
  if (problem) throw new Error(problem);
  const admin = await store.getAdmin();
  if (!admin) throw new Error("There is no admin yet.");
  const recoveryCode = await setNewCredentials(store, password);
  await store.clearAttempt(RECOVERY_KEY);
  await store.clearAttempt(loginKey(admin.username));
  return { username: admin.username, recoveryCode };
}
