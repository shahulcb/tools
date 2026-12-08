import { describe, expect, it } from "vitest";
import { marginsForRotation, placeImage } from "./geometry";
import { formatRanges, parseRanges } from "./ranges";

describe("parseRanges", () => {
  it("reads single pages, ranges and open ends", () => {
    expect(parseRanges("1-3, 5, 8-", 10)).toEqual([[0, 1, 2], [4], [7, 8, 9]]);
    expect(parseRanges("-2", 5)).toEqual([[0, 1]]);
    expect(parseRanges(" 4 ", 5)).toEqual([[3]]);
  });

  it.each([
    ["", 5, "Enter the pages"],
    ["0", 5, "start at 1"],
    ["7", 5, "has 5 pages"],
    ["3-1", 5, "runs backwards"],
    ["a-b", 5, "isn't a page"],
    ["-", 5, "isn't a page"],
  ])("explains %j", (text, count, message) => {
    expect(() => parseRanges(text, count)).toThrow(message);
  });

  it("formats selections compactly", () => {
    expect(formatRanges([4, 0, 1, 2, 9, 2])).toBe("1-3, 5, 10");
    expect(formatRanges([])).toBe("");
  });
});

describe("placeImage", () => {
  it("fits a portrait image inside A4 margins, centred, without stretching", () => {
    const placed = placeImage(1000, 2000, { pageSize: "a4", orientation: "auto", marginMm: 10 });
    expect(placed.pageWidth).toBeCloseTo(595.28);
    expect(placed.height).toBeCloseTo(841.89 - 2 * 28.35, 1);
    expect(placed.width / placed.height).toBeCloseTo(0.5);
    expect(placed.x).toBeCloseTo((595.28 - placed.width) / 2);
  });

  it("turns the page for a wide image when orientation is automatic", () => {
    const placed = placeImage(3000, 2000, { pageSize: "a4", orientation: "auto", marginMm: 0 });
    expect(placed.pageWidth).toBeCloseTo(841.89);
    expect(placeImage(3000, 2000, { pageSize: "a4", orientation: "portrait", marginMm: 0 }).pageWidth).toBeCloseTo(595.28);
  });

  it("makes the page the picture's size, within PDF's limit", () => {
    expect(placeImage(800, 600, { pageSize: "image", orientation: "auto", marginMm: 0 })).toMatchObject({ pageWidth: 800, pageHeight: 600, x: 0 });
    expect(placeImage(30000, 1000, { pageSize: "image", orientation: "auto", marginMm: 0 }).pageWidth).toBe(14400);
  });
});

describe("marginsForRotation", () => {
  const displayed = { top: 1, right: 2, bottom: 3, left: 4 };
  it("keeps margins on unrotated pages", () => {
    expect(marginsForRotation(displayed, 0)).toEqual(displayed);
  });
  it("maps each side for rotated pages", () => {
    // Shown turned 90° clockwise, the displayed top is the page's own left edge.
    expect(marginsForRotation(displayed, 90)).toEqual({ top: 2, right: 3, bottom: 4, left: 1 });
    expect(marginsForRotation(displayed, 180)).toEqual({ top: 3, right: 4, bottom: 1, left: 2 });
    expect(marginsForRotation(displayed, -90)).toEqual({ top: 4, right: 1, bottom: 2, left: 3 });
  });
});
