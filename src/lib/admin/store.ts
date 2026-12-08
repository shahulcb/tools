/** The one admin, as it is kept. Passwords and recovery codes are only ever stored as hashes. */
export interface AdminRecord {
  username: string;
  passwordHash: string;
  recoveryHash: string;
  /** Raised when the password changes, which ends every session already open. */
  sessionVersion: number;
  createdAt: number;
  lastLoginAt: number | null;
}

/** Wrong tries counted against one name (or against recovery), and whether it is locked. */
export interface Attempt {
  failures: number;
  lockedUntil: number;
}

/** What the login activity list records. */
export const ACTIVITY_TYPES = [
  "login_success",
  "login_failed",
  "login_locked",
  "logout",
  "password_changed",
  "username_changed",
  "password_recovered",
  "recovery_failed",
] as const;
export type ActivityType = (typeof ACTIVITY_TYPES)[number];

/** One line of the login activity list. */
export interface ActivityEntry {
  at: number;
  type: ActivityType;
  /** The name as it was typed, cut short. Never a password. */
  username: string;
  ip: string;
  userAgent: string;
}

/** Everything the admin sign-in needs from a database, so the rules can be tested without one. */
export interface AdminStore {
  getAdmin(): Promise<AdminRecord | null>;
  /** Stores the one admin. Returns false, and stores nothing, when an admin already exists. */
  insertAdmin(record: AdminRecord): Promise<boolean>;
  /** Changes some fields of the admin. `bumpSession` also ends every session already open. */
  updateAdmin(changes: Partial<Pick<AdminRecord, "username" | "passwordHash" | "recoveryHash" | "lastLoginAt">>, bumpSession?: boolean): Promise<void>;
  getAttempt(key: string): Promise<Attempt | null>;
  /** Counts one more wrong try and returns how many there now are. */
  addFailure(key: string, now: number): Promise<number>;
  lock(key: string, until: number): Promise<void>;
  clearAttempt(key: string): Promise<void>;
  addActivity(entry: ActivityEntry): Promise<void>;
  /** The newest entries first. */
  listActivity(limit: number): Promise<ActivityEntry[]>;
}
