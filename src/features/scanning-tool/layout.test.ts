import { describe, expect, it } from "vitest";
import { chooseGrid, fitInside, orientPaper, PAPERS, packShelves } from "./layout";

const a4 = PAPERS[0];
const base = { paper: a4, margin: 10, spacing: 4, count: 4, aspect: 0.707 };

describe("chooseGrid", () => {
  it("puts four portrait scans in a 2 × 2 grid on A4", () => {
    const grid = chooseGrid({ ...base, perPage: 4 });
    expect([grid.cols, grid.rows]).toEqual([2, 2]);
    expect(grid.cells).toHaveLength(4);
  });

  it("stacks two landscape cards one above the other, not side by side", () => {
    const grid = chooseGrid({ ...base, perPage: 2, count: 2, aspect: 85.6 / 54 });
    expect([grid.cols, grid.rows]).toEqual([1, 2]);
  });

  it("stacks two A4-shaped scans, which leaves them larger than side by side", () => {
    const grid = chooseGrid({ ...base, perPage: 2, count: 2, aspect: 0.707 });
    expect([grid.cols, grid.rows]).toEqual([1, 2]);
  });

  it("stands very tall scans side by side instead", () => {
    const grid = chooseGrid({ ...base, perPage: 2, count: 2, aspect: 0.3 });
    expect([grid.cols, grid.rows]).toEqual([2, 1]);
  });

  it("fits every scan on one page when no count per page is set", () => {
    const grid = chooseGrid({ ...base, perPage: null, count: 6 });
    expect(grid.perPage).toBeGreaterThanOrEqual(6);
  });

  it("keeps the cells inside the margins", () => {
    const grid = chooseGrid({ ...base, perPage: 6, count: 6 });
    for (const cell of grid.cells) {
      expect(cell.x).toBeGreaterThanOrEqual(10 - 1e-6);
      expect(cell.y).toBeGreaterThanOrEqual(10 - 1e-6);
      expect(cell.x + cell.width).toBeLessThanOrEqual(a4.width - 10 + 1e-6);
      expect(cell.y + cell.height).toBeLessThanOrEqual(a4.height - 10 + 1e-6);
    }
  });
});

describe("fitInside", () => {
  const cell = { x: 10, y: 20, width: 100, height: 50 };

  it("keeps a wide scan's shape and centres it", () => {
    const placed = fitInside(cell, 4);
    expect(placed.width / placed.height).toBeCloseTo(4);
    expect(placed.width).toBeLessThanOrEqual(cell.width);
    expect(placed.height).toBeLessThanOrEqual(cell.height);
    expect(placed.y).toBeCloseTo(cell.y + (cell.height - placed.height) / 2);
  });

  it("never spills out of a tall cell", () => {
    const placed = fitInside(cell, 0.2);
    expect(placed.height).toBeLessThanOrEqual(cell.height + 1e-6);
    expect(placed.x).toBeCloseTo(cell.x + (cell.width - placed.width) / 2);
  });
});

describe("orientPaper", () => {
  it("turns A4 on its side", () => {
    expect(orientPaper(a4, "landscape")).toMatchObject({ width: 297, height: 210 });
    expect(orientPaper(a4, "portrait")).toMatchObject({ width: 210, height: 297 });
  });
});

describe("packShelves", () => {
  const a4 = PAPERS[0];
  const card = { width: 85.6, height: 54 };
  const photo = { width: 35, height: 45 };

  it("puts an Aadhaar, a PAN and a photo on one sheet at their real size, in order", () => {
    const { placements, pages } = packShelves([card, card, photo], a4, 10, 4);
    expect(pages).toBe(1);
    expect(placements[0]).toMatchObject({ page: 0, x: 10, y: 10, width: 85.6, height: 54 });
    // The second card fits beside the first, and the photo drops to a new row below them.
    expect(placements[1].x).toBeCloseTo(10 + 85.6 + 4);
    expect(placements[1].y).toBe(10);
    expect(placements[2]).toMatchObject({ x: 10, width: 35, height: 45 });
    expect(placements[2].y).toBeCloseTo(10 + 54 + 4);
  });

  it("starts a new sheet when one is full", () => {
    const { placements, pages } = packShelves(Array.from({ length: 12 }, () => ({ width: 190, height: 100 })), a4, 10, 4);
    expect(pages).toBe(Math.ceil(12 / 2));
    expect(placements.map((place) => place.page)).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5]);
  });

  it("shrinks only an item that is too big for the sheet, and keeps its shape", () => {
    const { placements } = packShelves([{ width: 400, height: 200 }], a4, 10, 4);
    expect(placements[0].width).toBeCloseTo(190);
    expect(placements[0].height).toBeCloseTo(95);
  });

  it("returns one empty sheet for nothing", () => {
    expect(packShelves([], a4, 10, 4)).toEqual({ placements: [], pages: 1 });
  });
});
