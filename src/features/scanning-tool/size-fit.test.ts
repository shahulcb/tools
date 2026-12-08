import { describe, expect, it } from "vitest";
import { fitToSize, MIN_LONG_SIDE, QUALITY_FLOOR, QUALITY_TOP } from "./size-fit";

/** A stand-in for encoding a picture: size follows the pixels, and rises with quality. */
function fake(base: number, calls: { scale: number; quality: number }[] = []) {
  return async (scale: number, quality: number) => {
    calls.push({ scale, quality });
    return new Uint8Array(Math.round(base * scale * scale * (0.2 + 0.8 * quality)));
  };
}

const lossless = (base: number) => async (scale: number) => new Uint8Array(Math.round(base * scale * scale));

describe("fitToSize", () => {
  it("keeps the original when it already fits, and does no more work than that", async () => {
    const calls: { scale: number; quality: number }[] = [];
    const result = await fitToSize(fake(80_000, calls), 100_000, { lossy: true, longSide: 3000 });
    expect(result).toMatchObject({ fits: true, scale: 1, quality: QUALITY_TOP });
    expect(calls).toEqual([{ scale: 1, quality: QUALITY_TOP }]);
  });

  it("lowers only the quality when that is enough, and keeps it as high as the limit allows", async () => {
    // At the top quality the picture is 1,000,000 bytes; the limit needs a lower quality but not a smaller picture.
    const result = await fitToSize(fake(1_000_000), 600_000, { lossy: true, longSide: 3000 });
    expect(result.fits).toBe(true);
    expect(result.scale).toBe(1);
    expect(result.bytes.length).toBeLessThanOrEqual(600_000);
    expect(result.quality).toBeLessThan(QUALITY_TOP);
    expect(result.quality).toBeGreaterThan(QUALITY_FLOOR);
    // Close to the limit, not far below it.
    expect(result.bytes.length).toBeGreaterThan(540_000);
  });

  it("lowers the resolution only after the quality has reached its floor", async () => {
    const result = await fitToSize(fake(1_000_000), 100_000, { lossy: true, longSide: 3000 });
    expect(result.fits).toBe(true);
    expect(result.bytes.length).toBeLessThanOrEqual(100_000);
    expect(result.scale).toBeLessThan(1);
    expect(result.quality).toBeGreaterThanOrEqual(QUALITY_FLOOR);
    // It doesn't waste the room: the file is close to the limit.
    expect(result.bytes.length).toBeGreaterThan(80_000);
  });

  it("makes a lossless picture smaller by resolution alone", async () => {
    const calls: { scale: number; quality: number }[] = [];
    const measure = async (scale: number, quality: number) => {
      calls.push({ scale, quality });
      return lossless(900_000)(scale);
    };
    const result = await fitToSize(measure, 200_000, { lossy: false, longSide: 3000 });
    expect(result.fits).toBe(true);
    expect(result.bytes.length).toBeLessThanOrEqual(200_000);
    expect(result.scale).toBeLessThan(0.6);
    expect(result.quality).toBe(1);
    // Quality never comes into it.
    expect(calls.every((call) => call.quality === 1)).toBe(true);
  });

  it("gives up honestly when even the smallest allowed picture is over the limit, and says so", async () => {
    const result = await fitToSize(fake(5_000_000), 1_000, { lossy: true, longSide: 3000 });
    expect(result.fits).toBe(false);
    expect(result.bytes.length).toBeGreaterThan(1_000);
    // It stopped at a picture still big enough to read, not at a speck.
    expect(3000 * result.scale).toBeGreaterThanOrEqual(MIN_LONG_SIDE - 1);
  });

  it("never lowers the resolution below a readable size", async () => {
    const calls: { scale: number; quality: number }[] = [];
    await fitToSize(fake(5_000_000, calls), 1_000, { lossy: true, longSide: 2400 });
    expect(Math.min(...calls.map((call) => call.scale)) * 2400).toBeGreaterThanOrEqual(MIN_LONG_SIDE - 1);
  });

  it("doesn't shrink a picture that is already small below its own size by more than the quality floor allows", async () => {
    // A 500-pixel picture is already under the readable minimum, so its resolution is left alone.
    const calls: { scale: number; quality: number }[] = [];
    const result = await fitToSize(fake(400_000, calls), 10_000, { lossy: true, longSide: 500 });
    expect(Math.min(...calls.map((call) => call.scale))).toBeGreaterThanOrEqual(0.15);
    expect(result.fits === false || result.bytes.length <= 10_000).toBe(true);
  });

  it("finishes in a reasonable number of tries", async () => {
    for (const [base, limit] of [[1_000_000, 50_000], [8_000_000, 300_000], [300_000, 250_000], [2_000_000, 1_500_000]]) {
      const calls: { scale: number; quality: number }[] = [];
      await fitToSize(fake(base, calls), limit, { lossy: true, longSide: 3500 });
      expect(calls.length, `${base} -> ${limit}`).toBeLessThanOrEqual(20);
    }
  });
});
