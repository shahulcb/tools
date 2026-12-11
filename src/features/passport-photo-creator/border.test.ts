import { describe, expect, it } from "vitest";
import { hasWhiteBorder } from "./auto-crop";

function picture(width: number, height: number, border: boolean, inside: number) {
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const edge = x < 4 || y < 4 || x >= width - 4 || y >= height - 4;
      pixels.fill(border && edge ? 245 : inside, (y * width + x) * 4, (y * width + x) * 4 + 3);
      pixels[(y * width + x) * 4 + 3] = 255;
    }
  }
  return pixels;
}

describe("hasWhiteBorder", () => {
  it("sees a white edge around a darker picture", () => {
    expect(hasWhiteBorder(picture(80, 100, true, 120), 80, 100)).toBe(true);
  });
  it("ignores a picture with no edge, or a pale picture", () => {
    expect(hasWhiteBorder(picture(80, 100, false, 120), 80, 100)).toBe(false);
    expect(hasWhiteBorder(picture(80, 100, true, 235), 80, 100)).toBe(false);
  });
});
