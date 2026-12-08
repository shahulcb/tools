import { MongoClient, type Db } from "mongodb";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { MAX_CUSTOM_TYPES, type CustomIdType } from "@/features/id-card/custom-types";
import { createMongoIdTypeStore } from "./mongo";
import type { IdTypeStore } from "./store";

// Talks to a real MongoDB, so it only runs when asked: MONGODB_TEST_URI=<uri> pnpm test. It works in a database of its
// own that it creates and deletes, and never touches any other.
const URI = process.env.MONGODB_TEST_URI;
const SLOW = 120_000;

const type = (id: string, name: string, createdAt = 1): CustomIdType => ({
  id: `custom-${id}`,
  name,
  tools: { lamination: true, pvc: true },
  front: { page: 0, quad: [{ x: 0.1, y: 0.1 }, { x: 0.5, y: 0.1 }, { x: 0.5, y: 0.35 }, { x: 0.1, y: 0.35 }] },
  back: { page: 1, quad: [{ x: 0.1, y: 0.1 }, { x: 0.5, y: 0.1 }, { x: 0.5, y: 0.35 }, { x: 0.1, y: 0.35 }] },
  createdAt,
  updatedAt: createdAt,
});

describe.skipIf(!URI)("the MongoDB ID type store", () => {
  let client: MongoClient;
  let db: Db;
  let store: IdTypeStore;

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
    await db.collection("id_types").deleteMany({});
    store = await createMongoIdTypeStore(db);
  }, SLOW);

  it("keeps a type as it was given, and lists them oldest first", async () => {
    await store.insert(type("b", "Second", 20));
    await store.insert(type("a", "First", 10));
    const list = await store.list();
    expect(list.map((item) => item.name)).toEqual(["First", "Second"]);
    expect(list[0]).toEqual(type("a", "First", 10));
    expect(await store.get("custom-a")).toEqual(type("a", "First", 10));
    expect(await store.get("custom-missing")).toBeNull();
  }, SLOW);

  it("keeps only names, where each is listed, and where to cut: nothing else", async () => {
    await store.insert(type("a", "First"));
    const raw = await db.collection("id_types").findOne({});
    expect(Object.keys(raw!).sort()).toEqual(["_id", "back", "createdAt", "front", "name", "nameKey", "tools", "updatedAt"]);
  }, SLOW);

  it("lets the database itself refuse two types with the same name, even when both are added at once", async () => {
    const results = await Promise.all([store.insert(type("a", "Shop Card")), store.insert(type("b", "shop card"))]);
    expect(results.filter((result) => result === "ok")).toHaveLength(1);
    expect(results.filter((result) => result === "duplicate-name")).toHaveLength(1);
    expect(await store.list()).toHaveLength(1);
  }, SLOW);

  it("updates in place, keeps the id and creation time, and refuses a clash with another type", async () => {
    await store.insert(type("a", "Shop Card", 10));
    await store.insert(type("b", "Club Card", 20));
    const input = { name: "Shop Card 2", tools: { lamination: false, pvc: true }, front: type("a", "x").front, back: null };
    expect(await store.update("custom-a", input, 99)).toBe("ok");
    expect(await store.get("custom-a")).toMatchObject({ id: "custom-a", name: "Shop Card 2", createdAt: 10, updatedAt: 99, back: null, tools: { lamination: false, pvc: true } });
    expect(await store.update("custom-a", { ...input, name: "CLUB CARD" }, 100)).toBe("duplicate-name");
    expect(await store.update("custom-missing", input, 1)).toBe("missing");
  }, SLOW);

  it("removes only the one asked for", async () => {
    await store.insert(type("a", "Shop Card"));
    await store.insert(type("b", "Club Card"));
    expect(await store.remove("custom-a")).toBe(true);
    expect(await store.remove("custom-a")).toBe(false);
    expect((await store.list()).map((item) => item.name)).toEqual(["Club Card"]);
  }, SLOW);

  it("stops at the limit", async () => {
    const many = Array.from({ length: MAX_CUSTOM_TYPES }, (_, i) => ({ _id: `custom-${i}`, nameKey: `type ${i}`, name: `Type ${i}`, createdAt: i }));
    await db.collection("id_types").insertMany(many as never);
    expect(await store.insert(type("one-more", "One more"))).toBe("limit");
  }, SLOW);
});
