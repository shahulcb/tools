import { describe, expect, it } from "vitest";
import type { DetectedItem } from "@/lib/image/detect-items";
import { keepInside } from "./geometry";
import { pickPrints } from "./prints";

const size = { width: 1000, height: 1000 };

function item(left: number, top: number, right: number, bottom: number): DetectedItem {
  return {
    quad: [{ x: left, y: top }, { x: right, y: top }, { x: right, y: bottom }, { x: left, y: bottom }],
    width: (right - left) * size.width,
    height: (bottom - top) * size.height,
  };
}

const face = { leftEye: { x: 450, y: 400 }, rightEye: { x: 550, y: 400 }, chin: { x: 500, y: 550 }, foreheadTop: { x: 500, y: 330 } };

describe("pickPrints", () => {
  it("takes a print that holds the face", () => {
    const print = item(0.3, 0.2, 0.7, 0.7);
    expect(pickPrints([print], size, size, face)).toEqual([print.quad]);
  });

  it("ignores a person running off the edge of the picture", () => {
    expect(pickPrints([item(0.2, 0.2, 0.8, 1)], size, size, face)).toEqual([]);
  });

  it("ignores shapes that aren't prints, or don't hold the face", () => {
    expect(pickPrints([item(0.1, 0.3, 0.9, 0.6), item(0.05, 0.05, 0.25, 0.3)], size, size, face)).toEqual([]);
  });

  it("ignores a frame far larger than the face", () => {
    expect(pickPrints([item(0.2, 0.02, 0.8, 0.98)], size, size, { ...face, chin: { x: 500, y: 450 } })).toEqual([]);
  });
});

describe("keepInside", () => {
  it("zooms and shifts so no empty border shows", () => {
    const photo = { widthMm: 35, heightMm: 45, headMm: null };
    const framing = keepInside({ cx: 0, cy: 900, scale: 0.01, rotation: 0 }, 700, 900, photo);
    expect(framing).toEqual({ cx: 350, cy: 450, scale: 0.05, rotation: 0 });
  });
});
