"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { authenticate, changePassword, changeUsername as renameAdmin, recoverPassword, type Locked } from "@/lib/admin/admins";
import { recordActivity } from "@/lib/admin/activity";
import { getCurrentAdmin, requireAdmin } from "@/lib/admin/auth";
import { getStore } from "@/lib/admin/mongo-store";
import { ADMIN_COOKIE, ADMIN_PATH, createAdminSession, readAdminSessionConfig, type AdminSessionConfig } from "@/lib/admin/session";

/**
 * What a form gets back. `username` is kept so it doesn't have to be typed again after a mistake.
 * Passwords and codes are never sent back.
 */
export type LoginState = { error: string; username: string } | undefined;
export type RenameState = { error?: string; saved?: string } | undefined;
export type PasswordState = { error: string } | undefined;
export type RecoverState = { error: string; username: string } | { recoveryCode: string } | undefined;

const NOT_SET_UP = "Admin sign-in isn't set up on this server yet.";
const NO_DATABASE = "Couldn't reach the database. Try again in a moment.";

/** Behind a TLS-terminating proxy the app sees http, so the forwarded protocol counts too. */
async function isHttps(): Promise<boolean> {
  const list = await headers();
  return list.get("x-forwarded-proto")?.split(",")[0].trim() === "https" || list.get("origin")?.startsWith("https:") === true;
}

async function startSession(username: string, sessionVersion: number, config: AdminSessionConfig) {
  (await cookies()).set(ADMIN_COOKIE, await createAdminSession({ username, sessionVersion }, config), {
    httpOnly: true,
    secure: await isHttps(),
    // Never sent along with a request that starts on another website.
    sameSite: "strict",
    path: ADMIN_PATH,
    maxAge: config.hours * 3600,
  });
}

function lockedMessage(result: Locked): string {
  const minutes = Math.max(1, Math.ceil(result.retryAfterSeconds / 60));
  return `Too many wrong tries. Try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`;
}

const text = (data: FormData, name: string, max = 256) => {
  const value = data.get(name);
  return typeof value === "string" ? value.slice(0, max) : "";
};

export async function login(_previous: LoginState, formData: FormData): Promise<LoginState> {
  const username = text(formData, "username", 64);
  const password = text(formData, "password");
  // Without a signing key nobody can be signed in, so say so rather than fall back to anything weaker.
  const config = readAdminSessionConfig();
  if (!config) return { error: NOT_SET_UP, username };
  if (username.trim() === "" || password === "") return { error: "Enter your username and password.", username };

  let result;
  try {
    result = await authenticate(await getStore(), username, password);
  } catch (error) {
    console.error("Admin sign-in couldn't reach the database:", error);
    return { error: NO_DATABASE, username };
  }
  if (!result.ok) {
    // A lock is written down once, when it starts, so someone hammering a locked name can't fill the list.
    if (result.reason === "invalid") await recordActivity("login_failed", username);
    else if (result.fresh) await recordActivity("login_locked", username);
    return { error: result.reason === "locked" ? lockedMessage(result) : "Wrong username or password.", username };
  }

  await startSession(result.admin.username, result.admin.sessionVersion, config);
  await recordActivity("login_success", result.admin.username);
  redirect(ADMIN_PATH);
}

export async function logout() {
  const admin = await getCurrentAdmin();
  if (admin) await recordActivity("logout", admin.username);
  (await cookies()).delete({ name: ADMIN_COOKIE, path: ADMIN_PATH });
  redirect(`${ADMIN_PATH}/login`);
}

/** Renames the admin. The current password is asked for again, and the signed-in browser stays signed in under the new name. */
export async function changeUsername(_previous: RenameState, formData: FormData): Promise<RenameState> {
  const before = await requireAdmin();
  const config = readAdminSessionConfig();
  if (!config) return { error: NOT_SET_UP };
  const newUsername = text(formData, "username", 64);
  const password = text(formData, "password");
  if (newUsername.trim() === "" || password === "") return { error: "Enter the new username and your current password." };

  let result;
  try {
    result = await renameAdmin(await getStore(), newUsername, password);
  } catch (error) {
    console.error("Changing the admin username couldn't reach the database:", error);
    return { error: NO_DATABASE };
  }
  if (!result.ok) {
    if (result.reason === "locked") return { error: lockedMessage(result) };
    return { error: result.reason === "rejected" ? result.message : "That password isn't right." };
  }
  await startSession(result.admin.username, result.admin.sessionVersion, config);
  await recordActivity("username_changed", `${before.username} → ${result.admin.username}`);
  return { saved: result.admin.username };
}

/**
 * Changes the password, then signs out: every session ends, this one included, and the sign-in page says why. The current
 * password is asked for again, and a wrong one counts toward the same lock as signing in.
 */
export async function changeAdminPassword(_previous: PasswordState, formData: FormData): Promise<PasswordState> {
  const admin = await requireAdmin();
  const current = text(formData, "current");
  const next = text(formData, "password");
  if (current === "" || next === "") return { error: "Fill in your current password and the new one." };
  if (next !== text(formData, "confirm")) return { error: "The two new passwords are not the same." };

  let result;
  try {
    result = await changePassword(await getStore(), current, next);
  } catch (error) {
    console.error("Changing the admin password couldn't reach the database:", error);
    return { error: NO_DATABASE };
  }
  if (!result.ok) {
    if (result.reason === "locked") return { error: lockedMessage(result) };
    return { error: result.reason === "rejected" ? result.message : "That password isn't right." };
  }
  await recordActivity("password_changed", admin.username);
  (await cookies()).delete({ name: ADMIN_COOKIE, path: ADMIN_PATH });
  redirect(`${ADMIN_PATH}/login?notice=password-changed`);
}

/** Forgot password: the username and the recovery code set a new password, and a new recovery code is shown once. */
export async function recoverAccount(_previous: RecoverState, formData: FormData): Promise<RecoverState> {
  const username = text(formData, "username", 64);
  const code = text(formData, "code", 64);
  const password = text(formData, "password");
  if (username.trim() === "" || code.trim() === "" || password === "") return { error: "Fill in every box.", username };
  if (password !== text(formData, "confirm")) return { error: "The two passwords are not the same.", username };

  let result;
  try {
    result = await recoverPassword(await getStore(), username, code, password);
  } catch (error) {
    console.error("Password recovery couldn't reach the database:", error);
    return { error: NO_DATABASE, username };
  }
  if (result.ok) {
    await recordActivity("password_recovered", username);
    return { recoveryCode: result.recoveryCode };
  }
  if (result.reason === "locked") {
    if (result.fresh) await recordActivity("recovery_failed", username);
    return { error: lockedMessage(result), username };
  }
  if (result.reason === "weak") return { error: result.message, username };
  await recordActivity("recovery_failed", username);
  return { error: "That username and recovery code don't match.", username };
}
