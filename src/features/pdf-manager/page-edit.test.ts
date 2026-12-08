import { describe, expect, it } from "vitest";
import { clampCrop, dragCrop, pdfFileName, turn, turnCrop } from "./page-edit";

describe("page edits", () => {
  it("turns in quarter steps both ways", () => {
    expect(turn(0, true)).toBe(90);
    expect(turn(270, true)).toBe(0);
    expect(turn(0, false)).toBe(270);
  });

  it("keeps the same part of the picture when turning a crop", () => {
    const rect = { x: 0.1, y: 0.2, width: 0.3, height: 0.4 };
    const right = turnCrop(rect, true);
    expect(right.x).toBeCloseTo(0.4);
    expect(right.y).toBeCloseTo(0.1);
    expect(right).toMatchObject({ width: 0.4, height: 0.3 });
    const back = turnCrop(right, false);
    expect(back.x).toBeCloseTo(0.1);
    expect(back.y).toBeCloseTo(0.2);
    // Four turns come back to the start.
    let spun = rect;
    for (let i = 0; i < 4; i++) spun = turnCrop(spun, true);
    expect(spun.x).toBeCloseTo(rect.x);
    expect(spun.y).toBeCloseTo(rect.y);
  });

  it("drags a corner while the opposite corner stays put, inside the picture", () => {
    const rect = { x: 0.2, y: 0.2, width: 0.5, height: 0.5 };
    const moved = dragCrop(rect, "se", 0.1, 0.5);
    expect(moved.x).toBeCloseTo(0.2);
    expect(moved.width).toBeCloseTo(0.6);
    expect(moved.y + moved.height).toBeCloseTo(1);
    const flipped = dragCrop(rect, "nw", 0.9, 0);
    expect(flipped.width).toBeCloseTo(0.05);
  });

  it("keeps a moved box inside the picture", () => {
    expect(clampCrop({ x: 0.9, y: -0.2, width: 0.5, height: 0.5 })).toMatchObject({ x: 0.5, y: 0 });
  });

  it("makes a safe PDF file name", () => {
    expect(pdfFileName("images-to-pdf")).toBe("images-to-pdf.pdf");
    expect(pdfFileName("Aadhaar: front/back.PDF")).toBe("Aadhaar frontback.pdf");
    expect(pdfFileName("  ")).toBe("images-to-pdf.pdf");
  });
});
