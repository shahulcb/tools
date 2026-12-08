import { MongoClient, type Db } from "mongodb";
import { ADMIN_ID } from "./constants.ts";
import type { ActivityEntry, AdminRecord, AdminStore, Attempt } from "./store.ts";

const DEFAULT_DATABASE = "counter_tools";
const DUPLICATE_KEY = 11000;
/** Records of old wrong tries are removed by the database itself after this long. */
const KEEP_SECONDS = 24 * 3600;
/** The login activity list is kept this long, then MongoDB removes the oldest entries on its own. */
export const ACTIVITY_KEEP_DAYS = 90;

type AdminDocument = AdminRecord & { _id: string };
type AttemptDocument = Attempt & { _id: string; updatedAt: Date };
type ActivityDocument = Omit<ActivityEntry, "at"> & { at: Date };

/** The admin store on a MongoDB database: one `admin` document, and `login_attempts` for the wrong-try counts. */
export async function createMongoStore(db: Db): Promise<AdminStore> {
  const admin = db.collection<AdminDocument>("admin");
  const attempts = db.collection<AttemptDocument>("login_attempts");
  const activity = db.collection<ActivityDocument>("login_activity");
  // Idempotent. Lets MongoDB tidy old records away on its own.
  await attempts.createIndex({ updatedAt: 1 }, { expireAfterSeconds: KEEP_SECONDS });
  await activity.createIndex({ at: 1 }, { expireAfterSeconds: ACTIVITY_KEEP_DAYS * 24 * 3600 });

  return {
    async getAdmin() {
      const found = await admin.findOne({ _id: ADMIN_ID });
      if (!found) return null;
      const { _id, ...record } = found;
      void _id;
      return record;
    },
    async insertAdmin(record) {
      try {
        await admin.insertOne({ _id: ADMIN_ID, ...record });
        return true;
      } catch (error) {
        if (typeof error === "object" && error !== null && (error as { code?: number }).code === DUPLICATE_KEY) return false;
        throw error;
      }
    },
    async updateAdmin(changes, bumpSession = false) {
      await admin.updateOne({ _id: ADMIN_ID }, { $set: changes, ...(bumpSession ? { $inc: { sessionVersion: 1 } } : {}) });
    },
    async getAttempt(key) {
      const found = await attempts.findOne({ _id: key });
      return found ? { failures: found.failures, lockedUntil: found.lockedUntil } : null;
    },
    async addFailure(key, now) {
      const updated = await attempts.findOneAndUpdate(
        { _id: key },
        { $inc: { failures: 1 }, $set: { updatedAt: new Date(now) }, $setOnInsert: { lockedUntil: 0 } },
        { upsert: true, returnDocument: "after" },
      );
      return updated?.failures ?? 1;
    },
    async lock(key, until) {
      await attempts.updateOne({ _id: key }, { $set: { failures: 0, lockedUntil: until } });
    },
    async clearAttempt(key) {
      await attempts.deleteOne({ _id: key });
    },
    async addActivity(entry) {
      await activity.insertOne({ ...entry, at: new Date(entry.at) });
    },
    async listActivity(limit) {
      const found = await activity.find({}, { projection: { _id: 0 } }).sort({ at: -1 }).limit(limit).toArray();
      return found.map((item) => ({ ...item, at: item.at.getTime() }));
    },
  };
}

type Env = Record<string, string | undefined>;

// Only the connection is kept on globalThis, so a dev-server reload doesn't open a new one every time. The store built on
// top of it is kept in this module instead, so when the code changes it is rebuilt from the new code and never left
// holding the old.
const shared = globalThis as typeof globalThis & { __adminMongo?: Promise<MongoClient> };
let store: Promise<AdminStore> | undefined;

function connection(env: Env): Promise<MongoClient> {
  if (!shared.__adminMongo) {
    const uri = env.MONGODB_URI?.trim();
    if (!uri) return Promise.reject(new Error("MONGODB_URI is not set. The admin sign-in needs a database."));
    const client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000, maxPoolSize: 5 });
    shared.__adminMongo = client.connect().catch((error) => {
      shared.__adminMongo = undefined;
      void client.close();
      throw error;
    });
  }
  return shared.__adminMongo;
}

/**
 * The store the app uses, opened on first need. MONGODB_URI is required, and MONGODB_DB names the database
 * (counter_tools if not set). The connection is reused between requests.
 */
export function getStore(env: Env = process.env): Promise<AdminStore> {
  if (!store) {
    store = connection(env)
      .then((client) => createMongoStore(client.db(env.MONGODB_DB?.trim() || DEFAULT_DATABASE)))
      .catch((error) => {
        store = undefined;
        throw error;
      });
  }
  return store;
}

/** The database itself, for other parts of the app that keep their own collections beside the admin ones. */
export async function getDatabase(env: Env = process.env): Promise<Db> {
  return (await connection(env)).db(env.MONGODB_DB?.trim() || DEFAULT_DATABASE);
}

/** True when a database is configured. The tools work without one, so they ask before trying to use it. */
export function hasDatabase(env: Env = process.env): boolean {
  return Boolean(env.MONGODB_URI?.trim());
}

/** Closes the shared connection and forgets it, for tests. */
export async function closeStore(): Promise<void> {
  const client = shared.__adminMongo;
  store = undefined;
  shared.__adminMongo = undefined;
  if (client) await (await client.catch(() => null))?.close();
}
