// No imports beyond Node's own, so the create-admin command can use this file as it is.
import { randomInt } from "node:crypto";

/** No 0, O, 1, I or L, which are easy to mix up when copying a code by hand. */
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const GROUPS = 4;
const GROUP_LENGTH = 5;

/**
 * A recovery code is the way back in when the password is forgotten: 20 characters, about 100 bits, shown once
 * and written down by the admin. Only a hash of it is kept, so it can't be looked up again, only replaced.
 */
export function generateRecoveryCode(): string {
  const groups: string[] = [];
  for (let g = 0; g < GROUPS; g++) {
    let group = "";
    for (let c = 0; c < GROUP_LENGTH; c++) group += ALPHABET[randomInt(ALPHABET.length)];
    groups.push(group);
  }
  return groups.join("-");
}

/** Ignores case, dashes and spaces, so a code can be typed however it was written down. */
export function normaliseRecoveryCode(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "");
}
