import { describe, expect, it } from "vitest";
import { fitToBudget, type Encoder } from "./size-target";

/** A pretend JPEG encoder whose size grows with pixel count and quality, like the real thing. */
function fakeEncoder(fullSizeBytes: number): Encoder & { calls: [number, number][] } {
  const calls: [number, number][] = [];
  const encode = async (scale: number, quality: number) => {
    calls.push([scale, quality]);
    return new Uint8Array(Math.round(fullSizeBytes * scale * scale * (0.2 + quality)));
  };
  return Object.assign(encode, { calls });
}

describe("fitToBudget", () => {
  it("keeps full quality when the image already fits", async () => {
    const result = await fitToBudget(fakeEncoder(10_000), 50_000, 0.9);
    expect(result).toMatchObject({ scale: 1, quality: 0.9, fits: true });
  });

  it("lowers quality before shrinking the picture", async () => {
    const result = await fitToBudget(fakeEncoder(100_000), 80_000, 0.9);
    expect(result.fits).toBe(true);
    expect(result.scale).toBe(1);
    expect(result.quality).toBeLessThan(0.9);
    expect(result.bytes.length).toBeLessThanOrEqual(80_000);
    // Close to the budget, not far under it.
    expect(result.bytes.length).toBeGreaterThan(70_000);
  });

  it("shrinks the picture when the lowest quality is still too big", async () => {
    const result = await fitToBudget(fakeEncoder(1_000_000), 100_000, 0.9);
    expect(result.fits).toBe(true);
    expect(result.scale).toBeLessThan(1);
    expect(result.bytes.length).toBeLessThanOrEqual(100_000);
  });

  it("returns the smallest version when nothing fits", async () => {
    const result = await fitToBudget(fakeEncoder(1_000_000), 1, 0.9);
    expect(result.fits).toBe(false);
    expect(result.bytes.length).toBeGreaterThan(1);
  });
});
