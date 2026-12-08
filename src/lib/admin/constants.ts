// No imports, so the create-admin command can use this file as it is.

/** There is only ever one admin, kept under this fixed id, so the database itself refuses a second. */
export const ADMIN_ID = "admin";

/** Usernames are lowercase letters, digits, dots, dashes and underscores. */
export const USERNAME_PATTERN = /^[a-z0-9][a-z0-9._-]{2,31}$/;

export function normaliseUsername(value: string): string {
  return value.trim().toLowerCase();
}

/** Why a username can't be used, or null when it can. */
export function usernameProblem(username: string): string | null {
  return USERNAME_PATTERN.test(username)
    ? null
    : "Use 3 to 32 lowercase letters, digits, dots, dashes or underscores, starting with a letter or digit.";
}
