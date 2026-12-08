import { describe, expect, it } from "vitest";
import type { CustomIdType } from "@/features/id-card/custom-types";
import { MAX_CUSTOM_TYPES } from "@/features/id-card/custom-types";
import { createMemoryIdTypeStore } from "./store";

const type = (id: string, name: string, createdAt = 1): CustomIdType => ({
  id: `custom-${id}`,
  name,
  tools: { lamination: true, pvc: true },
  front: { page: 0, quad: [{ x: 0.1, y: 0.1 }, { x: 0.5, y: 0.1 }, { x: 0.5, y: 0.35 }, { x: 0.1, y: 0.35 }] },
  back: null,
  createdAt,
  updatedAt: createdAt,
});

describe("the ID type store", () => {
  it("lists types oldest first, and hands back copies", async () => {
    const store = createMemoryIdTypeStore();
    await store.insert(type("b", "Second", 20));
    await store.insert(type("a", "First", 10));
    expect((await store.list()).map((item) => item.name)).toEqual(["First", "Second"]);
    const [first] = await store.list();
    first.name = "Changed";
    expect((await store.list())[0].name).toBe("First");
  });

  it("refuses a second type with the same name, whatever its case", async () => {
    const store = createMemoryIdTypeStore();
    expect(await store.insert(type("a", "Shop Card"))).toBe("ok");
    expect(await store.insert(type("b", "shop card"))).toBe("duplicate-name");
    expect(await store.list()).toHaveLength(1);
  });

  it("updates a type in place, keeps its id and creation time, and refuses a clash with another", async () => {
    const store = createMemoryIdTypeStore();
    await store.insert(type("a", "Shop Card", 10));
    await store.insert(type("b", "Club Card", 20));
    const input = { name: "Shop Card 2", tools: { lamination: false, pvc: true }, front: type("a", "x").front, back: type("a", "x").front };
    expect(await store.update("custom-a", input, 99)).toBe("ok");
    expect(await store.get("custom-a")).toMatchObject({ id: "custom-a", name: "Shop Card 2", createdAt: 10, updatedAt: 99, tools: { lamination: false, pvc: true } });
    expect(await store.update("custom-a", { ...input, name: "club card" }, 100)).toBe("duplicate-name");
    expect(await store.update("custom-a", { ...input, name: "Shop Card 2" }, 101)).toBe("ok");
    expect(await store.update("custom-missing", input, 1)).toBe("missing");
  });

  it("removes a type, and only that one", async () => {
    const store = createMemoryIdTypeStore();
    await store.insert(type("a", "Shop Card"));
    await store.insert(type("b", "Club Card"));
    expect(await store.remove("custom-a")).toBe(true);
    expect(await store.remove("custom-a")).toBe(false);
    expect((await store.list()).map((item) => item.name)).toEqual(["Club Card"]);
    expect(await store.get("custom-a")).toBeNull();
  });

  it("stops at the limit", async () => {
    const store = createMemoryIdTypeStore();
    for (let i = 0; i < MAX_CUSTOM_TYPES; i++) expect(await store.insert(type(String(i), `Type ${i}`, i))).toBe("ok");
    expect(await store.insert(type("one-more", "One more"))).toBe("limit");
  });

  it("keeps a new cutting rule for a fixed type, replaces it, and removes it", async () => {
    const store = createMemoryIdTypeStore();
    const rule = { front: type("x", "x").front, back: null };
    expect(await store.getOverride("abha")).toBeNull();
    await store.setOverride("abha", rule, 5);
    await store.setOverride("abha", { ...rule, back: rule.front }, 9);
    expect(await store.listOverrides()).toHaveLength(1);
    expect(await store.getOverride("abha")).toMatchObject({ id: "abha", updatedAt: 9, back: rule.front });
    expect(await store.removeOverride("abha")).toBe(true);
    expect(await store.removeOverride("abha")).toBe(false);
  });
});
