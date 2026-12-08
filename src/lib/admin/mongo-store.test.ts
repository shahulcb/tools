import { MongoClient, type Db } from "mongodb";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { authenticate, changePassword, changeUsername, createAdmin, LOCK_MINUTES, MAX_FAILURES, ONLY_ONE_ADMIN, recoverPassword } from "./admins.ts";
import { ACTIVITY_KEEP_DAYS, closeStore, createMongoStore, getStore } from "./mongo-store.ts";
import type { AdminStore } from "./store.ts";

// Talks to a real MongoDB, so it only runs when asked: MONGODB_TEST_URI=<uri> pnpm test. It works in a database of its
// own that it creates and deletes, and never touches any other.
const URI = process.env.MONGODB_TEST_URI;
const SLOW = 120_000;
const GOOD = "correct horse battery staple";
const T0 = Date.now();

describe.skipIf(!URI)("the MongoDB admin store", () => {
  let client: MongoClient;
  let db: Db;
  let store: AdminStore;

  beforeAll(async () => {
    client = new MongoClient(URI!, { serverSelectionTimeoutMS: 15000 });
    await client.connect();
    db = client.db(`tools_test_${Math.random().toString(36).slice(2, 10)}`);
  }, SLOW);

  afterAll(async () => {
    await db.dropDatabase();
    await client.close();
  }, SLOW);

  beforeEach(async () => {
    await db.collection("admin").deleteMany({});
    await db.collection("login_attempts").deleteMany({});
    await db.collection("login_activity").deleteMany({});
    store = await createMongoStore(db);
  }, SLOW);

  it("keeps the admin as hashes, under one fixed id", async () => {
    const { recoveryCode } = await createAdmin(store, "counter", GOOD, T0);
    const documents = await db.collection("admin").find().toArray();
    expect(documents).toHaveLength(1);
    expect(documents[0]._id).toBe("admin");
    const text = JSON.stringify(documents[0]);
    expect(text).not.toContain(GOOD);
    expect(text).not.toContain(recoveryCode);
  }, SLOW);

  it("lets the database itself refuse a second admin, even when two are made at once", async () => {
    const results = await Promise.allSettled([createAdmin(store, "first", GOOD), createAdmin(store, "second", GOOD)]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const refused = results.find((result) => result.status === "rejected") as PromiseRejectedResult;
    expect(String(refused.reason)).toContain(ONLY_ONE_ADMIN);
    expect(await db.collection("admin").countDocuments()).toBe(1);
  }, SLOW);

  it("signs in, locks after five wrong tries and unlocks again", async () => {
    await createAdmin(store, "counter", GOOD, T0);
    expect((await authenticate(store, "counter", GOOD, T0)).ok).toBe(true);
    for (let i = 1; i < MAX_FAILURES; i++) expect(await authenticate(store, "counter", "nope nope nope", T0 + i)).toEqual({ ok: false, reason: "invalid" });
    expect(await authenticate(store, "counter", "nope nope nope", T0 + 10)).toMatchObject({ ok: false, reason: "locked" });
    expect(await authenticate(store, "counter", GOOD, T0 + 60_000)).toMatchObject({ ok: false, reason: "locked" });
    expect((await authenticate(store, "counter", GOOD, T0 + LOCK_MINUTES * 60_000 + 20)).ok).toBe(true);
  }, SLOW);

  it("counts wrong tries without losing any when they arrive together", async () => {
    await createAdmin(store, "counter", GOOD, T0);
    await Promise.all(Array.from({ length: 4 }, () => store.addFailure("login:counter", T0)));
    expect((await store.getAttempt("login:counter"))!.failures).toBe(4);
  }, SLOW);

  it("renames the admin and recovers the password with the recovery code", async () => {
    const { recoveryCode } = await createAdmin(store, "counter", GOOD, T0);
    expect(await changeUsername(store, "renamed", GOOD, T0)).toMatchObject({ ok: true, admin: { username: "renamed" } });
    const recovered = await recoverPassword(store, "renamed", recoveryCode, "a brand new passphrase 42", T0);
    if (!recovered.ok) throw new Error("expected recovery to work");
    expect((await authenticate(store, "renamed", "a brand new passphrase 42", T0)).ok).toBe(true);
    expect(await recoverPassword(store, "renamed", recoveryCode, "yet another passphrase 77", T0)).toEqual({ ok: false, reason: "invalid" });
    expect((await store.getAdmin())!.sessionVersion).toBe(2);
  }, SLOW);

  it("lets MongoDB tidy old attempt records away on its own", async () => {
    const indexes = await db.collection("login_attempts").indexes();
    expect(indexes.some((index) => index.key.updatedAt === 1 && index.expireAfterSeconds === 24 * 3600)).toBe(true);
  }, SLOW);

  it("changes the password, ends the sessions, and keeps the recovery code working", async () => {
    const { recoveryCode } = await createAdmin(store, "counter", GOOD, T0);
    expect(await changePassword(store, GOOD, "a brand new passphrase 42", T0)).toEqual({ ok: true });
    expect((await store.getAdmin())!.sessionVersion).toBe(2);
    expect(await authenticate(store, "counter", GOOD, T0)).toEqual({ ok: false, reason: "invalid" });
    expect((await authenticate(store, "counter", "a brand new passphrase 42", T0)).ok).toBe(true);
    expect((await recoverPassword(store, "counter", recoveryCode, "yet another passphrase 77", T0)).ok).toBe(true);
  }, SLOW);

  it("keeps the login activity, newest first, and cuts the list at the limit", async () => {
    for (const [index, at] of [T0 + 3, T0 + 1, T0 + 5, T0 + 2].entries()) {
      await store.addActivity({ at, type: index % 2 ? "login_failed" : "login_success", username: "counter", ip: "203.0.113.7", userAgent: "Mozilla/5.0" });
    }
    const list = await store.listActivity(100);
    expect(list.map((item) => item.at)).toEqual([T0 + 5, T0 + 3, T0 + 2, T0 + 1]);
    expect(list[0]).toEqual({ at: T0 + 5, type: "login_success", username: "counter", ip: "203.0.113.7", userAgent: "Mozilla/5.0" });
    expect(await store.listActivity(2)).toHaveLength(2);
  }, SLOW);

  it("lets MongoDB remove old login activity on its own after the set number of days", async () => {
    const indexes = await db.collection("login_activity").indexes();
    expect(indexes.some((index) => index.key.at === 1 && index.expireAfterSeconds === ACTIVITY_KEEP_DAYS * 24 * 3600)).toBe(true);
  }, SLOW);

  it("builds its store from the current code, even when an older store was left behind by a dev-server reload", async () => {
    // What an earlier version of the code left on globalThis: a store without the newer methods.
    (globalThis as { __adminStore?: unknown }).__adminStore = Promise.resolve({ getAdmin: async () => null });
    const fresh = await getStore({ MONGODB_URI: URI, MONGODB_DB: db.databaseName });
    expect(typeof fresh.listActivity).toBe("function");
    expect(typeof fresh.addActivity).toBe("function");
    expect(await fresh.listActivity(5)).toEqual([]);
    await closeStore();
  }, SLOW);
});
