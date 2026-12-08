import { describe, expect, it } from "vitest";
import { parseIdTypes, parseOverrides } from "./use-custom-types";

const quad = [{ x: 0.1, y: 0.1 }, { x: 0.5, y: 0.1 }, { x: 0.5, y: 0.35 }, { x: 0.1, y: 0.35 }];
const good = (id: string, name: string) => ({ id, name, tools: { lamination: true, pvc: false }, front: { page: 0, quad }, back: null });

describe("parseIdTypes", () => {
  it("keeps well-formed types, in order", () => {
    const types = parseIdTypes({ types: [good("custom-aaa", "First"), good("custom-bbb", "Second")] });
    expect(types.map((type) => type.name)).toEqual(["First", "Second"]);
    expect(types[0]).toMatchObject({ id: "custom-aaa", tools: { lamination: true, pvc: false }, back: null });
  });

  it("drops anything that isn't a well-formed type, so bad data can't reach the picker", () => {
    const types = parseIdTypes({
      types: [
        good("custom-ok", "Fine"),
        good("abha", "Pretends to be a fixed type"),
        good("custom-dup", "Twice"),
        good("custom-dup", "Twice again"),
        { ...good("custom-badbox", "Bad box"), front: { page: 0, quad: quad.slice(0, 3) } },
        { ...good("custom-notools", "No tool"), tools: { lamination: false, pvc: false } },
        { ...good("custom-markup", "<img src=x>"), name: "<img src=x>" },
        { id: 7, name: "No id" },
        null,
        "text",
      ],
    });
    expect(types.map((type) => type.id)).toEqual(["custom-ok", "custom-dup"]);
    expect(types[1].name).toBe("Twice");
  });

  it("gives an empty list for anything that isn't the expected answer", () => {
    for (const body of [null, undefined, "x", 5, [], {}, { types: "nope" }, { types: null }]) expect(parseIdTypes(body)).toEqual([]);
  });
});

describe("parseOverrides", () => {
  const rule = (id: unknown, front: unknown = { page: 0, quad }) => ({ id, front, back: null });

  it("keeps rules for fixed types only, and the first one for each", () => {
    const rules = parseOverrides({ overrides: [rule("abha"), rule("abha", { page: 1, quad }), rule("custom-x"), rule("nonsense"), rule(4)] });
    expect(Object.keys(rules)).toEqual(["abha"]);
    expect(rules.abha?.front.page).toBe(0);
  });

  it("drops a rule whose box can't be cut, and gives nothing for a bad answer", () => {
    expect(parseOverrides({ overrides: [rule("abha", { page: 0, quad: quad.slice(0, 3) })] })).toEqual({});
    for (const body of [null, {}, { overrides: "x" }]) expect(parseOverrides(body)).toEqual({});
  });
});
