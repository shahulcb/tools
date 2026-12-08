import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PDFDocument } from "pdf-lib";
import { getDocument, OPS } from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";
import { buildSheetPdf } from "./export";
import { CARD_H, CARD_W, computeLayout } from "./layout";

const POINTS_PER_MM = 72 / 25.4;
const jpeg = new Uint8Array(readFileSync(join(__dirname, "../../../e2e/fixtures/card.jpg")));
const a4Layout = computeLayout({ pouch: null, arrangement: "side-by-side", gap: 2, onA4: true });

type Matrix = [number, number, number, number, number, number];
const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

/** Reads the actual size and position each image has when a PDF reader draws the page, in points. */
async function imagePlacements(bytes: Uint8Array, pageNumber = 1) {
  const document = await getDocument({ data: bytes.slice() }).promise;
  const page = await document.getPage(pageNumber);
  const { fnArray, argsArray } = await page.getOperatorList();
  const stack: Matrix[] = [];
  let current: Matrix = [1, 0, 0, 1, 0, 0];
  const placements: { x: number; y: number; width: number; height: number }[] = [];
  fnArray.forEach((fn, index) => {
    if (fn === OPS.save) stack.push(current);
    else if (fn === OPS.restore) current = stack.pop() ?? current;
    else if (fn === OPS.transform) current = multiply(current, argsArray[index] as Matrix);
    else if (fn === OPS.paintImageXObject) {
      placements.push({ x: current[4], y: current[5], width: current[0], height: current[3] });
    }
  });
  return placements;
}

describe("buildSheetPdf", () => {
  it("creates an A4 page", async () => {
    const bytes = await buildSheetPdf([{ front: jpeg, back: jpeg }], a4Layout, { cutMarks: true });
    const [page] = (await PDFDocument.load(bytes)).getPages();
    expect(page.getWidth()).toBeCloseTo(595.28, 1);
    expect(page.getHeight()).toBeCloseTo(841.89, 1);
  });

  it("draws cards at exactly 85.6 × 54 mm in the right positions", async () => {
    const bytes = await buildSheetPdf([{ front: jpeg, back: jpeg }], a4Layout, { cutMarks: false });
    const placements = await imagePlacements(bytes);
    expect(placements).toHaveLength(2);
    const [slot] = a4Layout.slots;
    placements.forEach((placement, index) => {
      const expected = index === 0 ? slot.front : slot.back;
      expect(placement.width / POINTS_PER_MM).toBeCloseTo(CARD_W, 2);
      expect(placement.height / POINTS_PER_MM).toBeCloseTo(CARD_H, 2);
      expect(placement.x / POINTS_PER_MM).toBeCloseTo(expected.x, 2);
      // PDF y runs upward from the bottom of the page.
      expect((841.89 - placement.y) / POINTS_PER_MM).toBeCloseTo(expected.y + CARD_H, 1);
    });
  });

  it("starts a new page when a sheet is full", async () => {
    const items = Array.from({ length: a4Layout.capacity + 1 }, () => ({ front: jpeg, back: jpeg }));
    const bytes = await buildSheetPdf(items, a4Layout, { cutMarks: true });
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(2);
    expect(await imagePlacements(bytes, 2)).toHaveLength(2);
  });

  it("leaves the back slot empty for a single-sided card", async () => {
    const bytes = await buildSheetPdf([{ front: jpeg, back: null }], a4Layout, { cutMarks: true });
    expect(await imagePlacements(bytes)).toHaveLength(1);
  });
});
