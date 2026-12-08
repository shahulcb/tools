import { describe, expect, it } from "vitest";
import type { Raster } from "@/lib/image/quad";
import { signatureCutout } from "./signature";

const W = 600;
const H = 360;

/** A photo of paper that gets darker toward one corner, as a shadow does. */
function shadowedPaper(): Raster {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const level = 214 - ((x + y) / (W + H)) * 70;
      data.set([level, level - 2, level - 6, 255], (y * W + x) * 4);
    }
  }
  return { data, width: W, height: H };
}

function dot(raster: Raster, cx: number, cy: number, radius: number, colour: [number, number, number]) {
  for (let y = cy - radius; y <= cy + radius; y++) {
    for (let x = cx - radius; x <= cx + radius; x++) {
      if ((x - cx) ** 2 + (y - cy) ** 2 <= radius ** 2) raster.data.set([...colour, 255], (y * raster.width + x) * 4);
    }
  }
}

/** A wavy blue stroke from x 130 to x 470 and from y 130 to y 230. */
function sign(raster: Raster, colour: [number, number, number] = [25, 35, 120]) {
  for (let x = 130; x <= 470; x++) dot(raster, x, Math.round(180 + 45 * Math.sin((x - 130) / 28)), 3, colour);
}

const alphaAt = (raster: Raster, x: number, y: number) => raster.data[(y * raster.width + x) * 4 + 3];

describe("signatureCutout", () => {
  it("trims to the ink with a little room around it", () => {
    const paper = shadowedPaper();
    sign(paper);
    const cut = signatureCutout(paper)!;
    expect(cut).not.toBeNull();
    // The stroke is about 340 wide and 100 tall, so the cutout is only a little bigger.
    expect(cut.width).toBeGreaterThan(340);
    expect(cut.width).toBeLessThan(375);
    expect(cut.height).toBeGreaterThan(100);
    expect(cut.height).toBeLessThan(135);
    expect(cut.width).toBeLessThan(W * 0.7);
  });

  it("ignores a stray speck far from the signature", () => {
    const paper = shadowedPaper();
    sign(paper);
    dot(paper, 40, 30, 1, [20, 20, 20]);
    const cut = signatureCutout(paper)!;
    expect(cut.width).toBeLessThan(375);
    expect(cut.height).toBeLessThan(135);
  });

  it("makes the paper transparent, shadow included, and keeps the ink", () => {
    const paper = shadowedPaper();
    sign(paper);
    const cut = signatureCutout(paper)!;
    // Corners are paper, in the lightest and the darkest part of the shadow alike.
    expect(alphaAt(cut, 1, 1)).toBe(0);
    expect(alphaAt(cut, cut.width - 2, cut.height - 2)).toBe(0);
    expect(alphaAt(cut, 1, cut.height - 2)).toBe(0);
    // Somewhere along the stroke is solid ink.
    let strongest = 0;
    for (let i = 3; i < cut.data.length; i += 4) strongest = Math.max(strongest, cut.data[i]);
    expect(strongest).toBe(255);
  });

  it("keeps the colour of the pen", () => {
    const paper = shadowedPaper();
    sign(paper, [25, 35, 120]);
    const cut = signatureCutout(paper)!;
    for (let i = 0; i < cut.data.length; i += 4) {
      if (cut.data[i + 3] === 255) {
        expect(cut.data[i + 2]).toBeGreaterThan(cut.data[i]);
        expect(cut.data[i + 2]).toBeGreaterThan(cut.data[i + 1]);
        return;
      }
    }
    throw new Error("no solid ink found");
  });

  it("returns null for blank paper", () => {
    expect(signatureCutout(shadowedPaper())).toBeNull();
  });

  it("returns null for a picture that is mostly dark, which is not a signature", () => {
    const paper = shadowedPaper();
    for (let y = 40; y < 320; y++) for (let x = 40; x < 560; x++) paper.data.set([10, 10, 10, 255], (y * W + x) * 4);
    expect(signatureCutout(paper)).toBeNull();
  });
});
