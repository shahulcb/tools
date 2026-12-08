import type { ActivityEntry, AdminRecord, AdminStore, Attempt } from "./store.ts";

/** An admin store that lives in memory. It follows the same rules as the MongoDB one, so the sign-in logic can be tested without a database. */
export function createMemoryStore(): AdminStore {
  let admin: AdminRecord | null = null;
  const attempts = new Map<string, Attempt>();
  const activity: ActivityEntry[] = [];
  return {
    async getAdmin() {
      return admin && { ...admin };
    },
    async insertAdmin(record) {
      if (admin) return false;
      admin = { ...record };
      return true;
    },
    async updateAdmin(changes, bumpSession = false) {
      if (!admin) return;
      admin = { ...admin, ...changes, sessionVersion: admin.sessionVersion + (bumpSession ? 1 : 0) };
    },
    async getAttempt(key) {
      const found = attempts.get(key);
      return found ? { ...found } : null;
    },
    async addFailure(key) {
      const next = { failures: (attempts.get(key)?.failures ?? 0) + 1, lockedUntil: attempts.get(key)?.lockedUntil ?? 0 };
      attempts.set(key, next);
      return next.failures;
    },
    async lock(key, until) {
      attempts.set(key, { failures: 0, lockedUntil: until });
    },
    async clearAttempt(key) {
      attempts.delete(key);
    },
    async addActivity(entry) {
      activity.push({ ...entry });
    },
    async listActivity(limit) {
      return activity
        .map((entry, index) => ({ entry, index }))
        .sort((a, b) => b.entry.at - a.entry.at || b.index - a.index)
        .slice(0, limit)
        .map(({ entry }) => ({ ...entry }));
    },
  };
}
