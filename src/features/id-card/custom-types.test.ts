import { describe, expect, it } from "vitest";
import { rotateQuadClockwise, type Quad } from "@/lib/image/quad";
import { LAMINATION_ID_TYPES, PVC_ID_TYPES } from "./config";
import { customPlan, MAX_NAME, MAX_PAGE_INDEX, orientQuad, untouchedQuad, validateCustomIdType, withCustomTypes, type CustomIdTypeInput } from "./custom-types";

const rect = (left: number, top: number, right: number, bottom: number): Quad => [
  { x: left, y: top },
  { x: right, y: top },
  { x: right, y: bottom },
  { x: left, y: bottom },
];

const valid = (): CustomIdTypeInput => ({
  name: "Shop Membership Card",
  tools: { lamination: true, pvc: false },
  front: { page: 0, quad: rect(0.1, 0.1, 0.5, 0.35) },
  back: { page: 0, quad: rect(0.1, 0.4, 0.5, 0.65) },
});

describe("validateCustomIdType", () => {
  it("accepts a good type, and returns a clean copy", () => {
    const result = validateCustomIdType({ ...valid(), extra: "ignored", name: "  Shop   Membership  Card " });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.name).toBe("Shop Membership Card");
    expect(Object.keys(result.value).sort()).toEqual(["back", "front", "name", "tools"]);
  });

  it("takes a type with no back, as null or left out", () => {
    for (const back of [null, undefined]) {
      const result = validateCustomIdType({ ...valid(), back });
      expect(result.ok && result.value.back).toBeNull();
    }
  });

  it("refuses names that are empty, too short, too long or contain markup", () => {
    for (const name of ["", " ", "A", "x".repeat(MAX_NAME + 1), "bad <b>name</b>", "bad\u0001name", 42, null]) {
      expect(validateCustomIdType({ ...valid(), name }).ok).toBe(false);
    }
  });

  it("treats tabs and runs of spaces as ordinary spacing", () => {
    const result = validateCustomIdType({ ...valid(), name: "Shop\t\t Card" });
    expect(result.ok && result.value.name).toBe("Shop Card");
  });

  it("refuses a name already in use, whatever its case or spacing", () => {
    const taken = ["Voter ID", "UTI PAN"];
    expect(validateCustomIdType({ ...valid(), name: "voter id" }, taken)).toMatchObject({ ok: false, error: expect.stringContaining("already") });
    expect(validateCustomIdType({ ...valid(), name: "  UTI   PAN " }, taken).ok).toBe(false);
    expect(validateCustomIdType({ ...valid(), name: "Voter ID Two" }, taken).ok).toBe(true);
  });

  it("refuses the fixed types' names, so an added type can't be mistaken for one", () => {
    const fixed = [...LAMINATION_ID_TYPES, ...PVC_ID_TYPES].map((type) => type.name);
    expect(fixed.length).toBeGreaterThan(20);
    expect(validateCustomIdType({ ...valid(), name: "E Aadhaar" }, fixed).ok).toBe(false);
  });

  it("needs at least one tool to list it in", () => {
    expect(validateCustomIdType({ ...valid(), tools: { lamination: false, pvc: false } }).ok).toBe(false);
    expect(validateCustomIdType({ ...valid(), tools: { lamination: true } }).ok).toBe(false);
    expect(validateCustomIdType({ ...valid(), tools: { lamination: "yes", pvc: false } }).ok).toBe(false);
    expect(validateCustomIdType({ ...valid(), tools: { lamination: false, pvc: true } }).ok).toBe(true);
    expect(validateCustomIdType({ ...valid(), tools: { lamination: true, pvc: true } }).ok).toBe(true);
  });

  it("needs a front, and checks the back when there is one", () => {
    expect(validateCustomIdType({ ...valid(), front: undefined }).ok).toBe(false);
    expect(validateCustomIdType({ ...valid(), back: { page: 0 } }).ok).toBe(false);
    expect(validateCustomIdType({ ...valid(), back: { page: 1, quad: rect(0, 0, 1, 1) } }).ok).toBe(true);
  });

  it("refuses a page that isn't a page of a file the tools read", () => {
    for (const page of [-1, 1.5, MAX_PAGE_INDEX + 1, "0", null]) {
      expect(validateCustomIdType({ ...valid(), front: { page, quad: rect(0.1, 0.1, 0.5, 0.35) } }).ok).toBe(false);
    }
    expect(validateCustomIdType({ ...valid(), front: { page: MAX_PAGE_INDEX, quad: rect(0.1, 0.1, 0.5, 0.35) } }).ok).toBe(true);
  });

  it("refuses corners that are missing, not numbers, or outside the page", () => {
    const bad: unknown[] = [
      rect(0.1, 0.1, 0.5, 0.35).slice(0, 3),
      [...rect(0.1, 0.1, 0.5, 0.35).slice(0, 3), { x: "0.1", y: 0.3 }],
      [...rect(0.1, 0.1, 0.5, 0.35).slice(0, 3), { x: Number.NaN, y: 0.3 }],
      rect(-0.1, 0.1, 0.5, 0.35),
      rect(0.1, 0.1, 1.2, 0.35),
      "a box",
    ];
    for (const quad of bad) expect(validateCustomIdType({ ...valid(), front: { page: 0, quad } }).ok).toBe(false);
  });

  it("refuses a box that is a speck, a line or crosses over itself", () => {
    expect(validateCustomIdType({ ...valid(), front: { page: 0, quad: rect(0.1, 0.1, 0.12, 0.12) } }).ok).toBe(false);
    expect(validateCustomIdType({ ...valid(), front: { page: 0, quad: rect(0.1, 0.1, 0.9, 0.1) } }).ok).toBe(false);
    const bowTie: Quad = [{ x: 0.1, y: 0.1 }, { x: 0.5, y: 0.4 }, { x: 0.5, y: 0.1 }, { x: 0.1, y: 0.4 }];
    expect(validateCustomIdType({ ...valid(), front: { page: 0, quad: bowTie } }).ok).toBe(false);
  });

  it("accepts a tilted box, which is how a card photographed on a slant is marked", () => {
    const tilted: Quad = [{ x: 0.12, y: 0.1 }, { x: 0.52, y: 0.14 }, { x: 0.5, y: 0.4 }, { x: 0.1, y: 0.36 }];
    expect(validateCustomIdType({ ...valid(), front: { page: 0, quad: tilted } }).ok).toBe(true);
  });

  it("refuses anything that isn't an object", () => {
    for (const input of [null, undefined, "x", 5, [], true]) expect(validateCustomIdType(input).ok).toBe(false);
  });
});

describe("orientQuad", () => {
  it("leaves a card that is wider than tall as it is, and turns one that is taller", () => {
    const wide = rect(0.1, 0.1, 0.6, 0.4);
    expect(orientQuad(wide, 1000, 1000)).toBe(wide);
    const tall = rect(0.1, 0.1, 0.4, 0.7);
    const turned = orientQuad(tall, 1000, 1000);
    expect(turned).not.toBe(tall);
    // Turned clockwise: the old bottom-left is now first.
    expect(turned[0]).toEqual(tall[3]);
  });

  it("judges by the card's size on the page, not by its fractions", () => {
    // 30% of a wide page is wider than 40% of the height of that page.
    expect(orientQuad(rect(0, 0, 0.3, 0.4), 2000, 500)).toEqual(rect(0, 0, 0.3, 0.4));
  });
});

describe("untouchedQuad", () => {
  it("undoes the turn the automatic finder gives a portrait card, so a saved rule is never turned twice", () => {
    const tall = rect(0.1, 0.1, 0.4, 0.7);
    const found = orientQuad(tall, 1000, 1000);
    expect(found).toEqual(rotateQuadClockwise(tall));
    expect(untouchedQuad(found, 1000, 1000)).toEqual(tall);
    // Turned again when a file is cut, exactly once.
    expect(orientQuad(untouchedQuad(found, 1000, 1000), 1000, 1000)).toEqual(found);
  });

  it("leaves a card that is wider than tall as it is", () => {
    const wide = rect(0.1, 0.1, 0.6, 0.4);
    expect(untouchedQuad(wide, 1000, 1000)).toBe(wide);
  });
});

describe("customPlan", () => {
  const type = { front: { page: 0, quad: rect(0.1, 0.1, 0.6, 0.4) }, back: { page: 1, quad: rect(0.1, 0.1, 0.6, 0.4) } };
  const page = { width: 1000, height: 1400 };

  it("gives the front and the back on their own pages", () => {
    const plan = customPlan(type, [page, page])!;
    expect(plan.front.pageIndex).toBe(0);
    expect(plan.back!.pageIndex).toBe(1);
  });

  it("gives only the front when the file has no page for the back", () => {
    expect(customPlan(type, [page])!.back).toBeUndefined();
  });

  it("gives nothing when the file has no page the front is on", () => {
    expect(customPlan({ ...type, front: { page: 2, quad: type.front.quad } }, [page, page])).toBeNull();
    expect(customPlan(type, [])).toBeNull();
  });

  it("gives no back for a type that has none", () => {
    expect(customPlan({ ...type, back: null }, [page, page])!.back).toBeUndefined();
  });

  it("turns a portrait card to landscape, as the tools do for the fixed types", () => {
    const portrait = { front: { page: 0, quad: rect(0.1, 0.1, 0.4, 0.7) }, back: null };
    const plan = customPlan(portrait, [page])!;
    expect(plan.front.quad[0]).toEqual(portrait.front.quad[3]);
  });
});

describe("withCustomTypes", () => {
  const fixed = [
    { id: "abha" as const, name: "ABHA Card" },
    { id: "voterid" as const, name: "Voter ID Old" },
    { id: "auto" as const, name: "Other (Auto detect)" },
  ];
  const added = [
    { id: "custom-aaaa" as const, name: "Shop Card" },
    { id: "custom-bbbb" as const, name: "Club Card" },
  ];

  it("adds the new types after the fixed ones, and keeps 'Other (Auto detect)' last", () => {
    expect(withCustomTypes(fixed, added).map((type) => type.name)).toEqual(["ABHA Card", "Voter ID Old", "Shop Card", "Club Card", "Other (Auto detect)"]);
  });

  it("appends them when a list has no 'Other' entry", () => {
    expect(withCustomTypes(fixed.slice(0, 2), added).map((type) => type.name)).toEqual(["ABHA Card", "Voter ID Old", "Shop Card", "Club Card"]);
  });

  it("changes nothing for the fixed types when there is nothing to add", () => {
    expect(withCustomTypes(fixed, [])).toEqual(fixed);
    expect(withCustomTypes(LAMINATION_ID_TYPES, [])).toEqual([...LAMINATION_ID_TYPES]);
    expect(withCustomTypes(PVC_ID_TYPES, [])).toEqual([...PVC_ID_TYPES]);
  });

  it("never reorders or renames the fixed types", () => {
    const merged = withCustomTypes(PVC_ID_TYPES, added);
    expect(merged.filter((type) => !type.id.startsWith("custom-"))).toEqual([...PVC_ID_TYPES]);
    expect(merged.at(-1)!.id).toBe("auto");
  });
});
