import { beforeEach, describe, expect, it, vi } from "vitest";
import { CARD_H, CARD_W } from "@/features/id-lamination/layout";
import { computePlacement, previewImageStyle, type PvcOptions } from "./placement";
import { DEFAULT_PREFERENCE, loadPreference, savePreference } from "./preference";

const base: PvcOptions = { printer: "card", alignment: "center", border: 0, bleed: 0 };
const PAIR = 2 * CARD_W + 2;

describe("computePlacement", () => {
  it("makes the page exactly CR80 for a card printer, one card per page", () => {
    const { pageWidth, pageHeight, slots, sideBySide } = computePlacement(base);
    expect([pageWidth, pageHeight]).toEqual([CARD_W, CARD_H]);
    expect(sideBySide).toBe(false);
    expect(slots).toHaveLength(1);
    expect(slots[0].image).toEqual({ x: 0, y: 0, width: CARD_W, height: CARD_H });
  });

  it("extends the image and page past the card edge with bleed", () => {
    const { pageWidth, pageHeight, slots: [{ trim, image }] } = computePlacement({ ...base, bleed: 1 });
    expect(pageWidth).toBeCloseTo(CARD_W + 2);
    expect(pageHeight).toBeCloseTo(CARD_H + 2);
    expect(trim).toMatchObject({ x: 1, y: 1, width: CARD_W, height: CARD_H });
    expect(image).toMatchObject({ x: 0, y: 0 });
    expect(image.width).toBeCloseTo(CARD_W + 2);
  });

  it("shrinks the image inside a border, without stretching it", () => {
    const { pageWidth, slots: [{ image }] } = computePlacement({ ...base, border: 2 });
    expect(pageWidth).toBe(CARD_W);
    expect(image.height).toBeCloseTo(CARD_H - 4);
    expect(image.width / image.height).toBeCloseTo(CARD_W / CARD_H);
    expect(image.x).toBeCloseTo((CARD_W - image.width) / 2);
    expect(image.y).toBeCloseTo(2);
  });

  it("ignores bleed when a border is set", () => {
    const { pageWidth, slots: [{ image }] } = computePlacement({ ...base, border: 2, bleed: 3 });
    expect(pageWidth).toBe(CARD_W);
    expect(image.height).toBeCloseTo(CARD_H - 4);
  });

  it("puts front and back side by side on one sheet, with a cutting gap", () => {
    const { pageWidth, pageHeight, slots, sideBySide } = computePlacement({ ...base, printer: "canon" });
    expect([pageWidth, pageHeight]).toEqual([210, 297]);
    expect(sideBySide).toBe(true);
    expect(slots).toHaveLength(2);
    expect(slots[1].trim.x - (slots[0].trim.x + CARD_W)).toBeCloseTo(2);
    expect(slots[0].trim.y).toBeCloseTo(5);
    expect(slots[1].trim.y).toBeCloseTo(5);
  });

  it.each([
    ["center", (210 - PAIR) / 2],
    ["left", 5],
    ["right", 210 - 5 - PAIR],
  ] as const)("aligns the pair across an A4 sheet: %s", (alignment, x) => {
    const { slots } = computePlacement({ ...base, printer: "canon", alignment });
    expect(slots[0].trim.x).toBeCloseTo(x);
    expect(slots[1].trim.x + CARD_W).toBeCloseTo(x + PAIR);
  });

  it("keeps the pair inside the margins of every sheet", () => {
    for (const printer of ["canon", "dragonP", "dragonL"] as const) {
      for (const alignment of ["left", "center", "right"] as const) {
        const { pageWidth, slots } = computePlacement({ ...base, printer, alignment });
        expect(slots[0].trim.x).toBeGreaterThanOrEqual(5);
        expect(slots[1].trim.x + CARD_W).toBeLessThanOrEqual(pageWidth - 5);
      }
    }
  });

  it("turns a Dragon landscape sheet on its side", () => {
    const { pageWidth, pageHeight, slots } = computePlacement({ ...base, printer: "dragonL", alignment: "right" });
    expect([pageWidth, pageHeight]).toEqual([297, 210]);
    expect(slots[1].trim.x + CARD_W).toBeCloseTo(297 - 5);
  });

  it("gives the Epson tray a card-sized page, one card at a time", () => {
    const { pageWidth, pageHeight, slots, sideBySide } = computePlacement({ ...base, printer: "epson" });
    expect([pageWidth, pageHeight]).toEqual([CARD_W, CARD_H]);
    expect(sideBySide).toBe(false);
    expect(slots).toHaveLength(1);
  });

  it("does not move the on-screen preview for sheet alignment", () => {
    expect(previewImageStyle({ border: 0, bleed: 0 })).toMatchObject({ left: "0%", top: "0%", width: "100%", height: "100%" });
  });
});

describe("printer preference storage", () => {
  beforeEach(() => {
    const items = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => items.set(key, value),
    });
  });

  it("round-trips the printer and alignment", () => {
    const value = { printer: "dragonL", alignment: "right" } as const;
    savePreference(value);
    expect(loadPreference()).toEqual(value);
  });

  it("falls back to the card printer with nothing saved", () => {
    expect(loadPreference()).toEqual(DEFAULT_PREFERENCE);
  });

  it("ignores corrupt data and printers that no longer exist", () => {
    localStorage.setItem("id-pvc.printer.v1", "{not json");
    expect(loadPreference()).toEqual(DEFAULT_PREFERENCE);
    localStorage.setItem("id-pvc.printer.v1", JSON.stringify({ printer: "a4-tray", alignment: "top-left" }));
    expect(loadPreference()).toEqual(DEFAULT_PREFERENCE);
  });

  it("reports failure rather than throwing when storage is blocked", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    });
    expect(loadPreference()).toEqual(DEFAULT_PREFERENCE);
    expect(savePreference({ printer: "canon", alignment: "left" })).toBe(false);
  });
});
