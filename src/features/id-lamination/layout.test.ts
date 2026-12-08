import { describe, expect, it } from "vitest";
import { A4_H, A4_W, CARD_H, CARD_W, computeLayout, cutMarks, paginate, type LayoutOptions } from "./layout";

const base: LayoutOptions = { pouch: null, arrangement: "side-by-side", gap: 2, onA4: true };
const pouch65 = { long: 95, short: 65 };
const pouch70 = { long: 100, short: 70 };

describe("computeLayout", () => {
  it("fits five pairs on A4 without pouch spacing", () => {
    expect(computeLayout(base).capacity).toBe(5);
  });

  it("fits four pairs on A4 at 65×95 mm pouch spacing", () => {
    expect(computeLayout({ ...base, pouch: pouch65 }).capacity).toBe(4);
  });

  it("reports zero capacity when a pair is wider than the printable page", () => {
    expect(computeLayout({ ...base, pouch: pouch70 }).capacity).toBe(0);
  });

  it("fits 70×100 mm pouches when stacked top and bottom", () => {
    expect(computeLayout({ ...base, pouch: pouch70, arrangement: "top-bottom" }).capacity).toBe(2);
  });

  it.each([
    [null, "side-by-side"],
    [pouch65, "side-by-side"],
    [null, "top-bottom"],
    [pouch65, "top-bottom"],
  ] as const)("keeps every card inside the page margins (pouch %j, %s)", (pouch, arrangement) => {
    const { slots } = computeLayout({ ...base, pouch, arrangement });
    expect(slots.length).toBeGreaterThan(0);
    for (const slot of slots) {
      for (const card of [slot.front, slot.back]) {
        expect(card.x).toBeGreaterThanOrEqual(5);
        expect(card.y).toBeGreaterThanOrEqual(5);
        expect(card.x + CARD_W).toBeLessThanOrEqual(A4_W - 5);
        expect(card.y + CARD_H).toBeLessThanOrEqual(A4_H - 5);
      }
    }
  });

  it("never overlaps cards", () => {
    const { slots } = computeLayout({ ...base, arrangement: "top-bottom" });
    const cards = slots.flatMap((slot) => [slot.front, slot.back]);
    cards.forEach((a, i) => {
      cards.slice(i + 1).forEach((b) => {
        const apart = a.x + CARD_W <= b.x || b.x + CARD_W <= a.x || a.y + CARD_H <= b.y || b.y + CARD_H <= a.y;
        expect(apart).toBe(true);
      });
    });
  });

  it("separates front and back by exactly the gap without pouches", () => {
    const [slot] = computeLayout({ ...base, gap: 3 }).slots;
    expect(slot.back.x - (slot.front.x + CARD_W)).toBeCloseTo(3);
    expect(slot.back.y).toBe(slot.front.y);
  });

  it("centres the card within its pouch", () => {
    const [slot] = computeLayout({ ...base, pouch: pouch65, gap: 0 }).slots;
    expect(slot.back.x - slot.front.x).toBeCloseTo(95);
    expect(slot.front.y).toBeCloseTo(5 + (65 - CARD_H) / 2);
  });

  it("sizes the page to one pair when not arranging on A4", () => {
    const layout = computeLayout({ ...base, onA4: false });
    expect(layout.capacity).toBe(1);
    expect(layout.pageWidth).toBeCloseTo(2 * CARD_W + 2 + 10);
    expect(layout.pageHeight).toBeCloseTo(CARD_H + 10);
  });
});

describe("paginate", () => {
  it("splits items across pages", () => {
    expect(paginate([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
  });

  it("returns nothing when no items fit", () => {
    expect(paginate([1], 0)).toEqual([]);
  });
});

describe("cutMarks", () => {
  it("draws eight ticks that stay outside the card", () => {
    const lines = cutMarks({ x: 10, y: 10 });
    expect(lines).toHaveLength(8);
    for (const { x1, y1, x2, y2 } of lines) {
      const midX = (x1 + x2) / 2;
      const midY = (y1 + y2) / 2;
      const inside = midX > 10 && midX < 10 + CARD_W && midY > 10 && midY < 10 + CARD_H;
      expect(inside).toBe(false);
    }
  });
});
