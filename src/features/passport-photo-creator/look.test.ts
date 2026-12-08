import { describe, expect, it } from "vitest";
import type { Raster } from "@/lib/image/quad";
import { applyShadows, autoLook, hexToRgb, recolourDress } from "./look";

function solid(width: number, height: number, rgb: [number, number, number]): Raster {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) data.set([...rgb, 255], i);
  return { data, width, height };
}

function pixel({ data, width }: Raster, x: number, y: number) {
  const i = (y * width + x) * 4;
  return [data[i], data[i + 1], data[i + 2]];
}

describe("applyShadows", () => {
  it("lifts dark tones much more than light ones, and leaves black alone", () => {
    const raster: Raster = { data: new Uint8ClampedArray([40, 40, 40, 255, 220, 220, 220, 255, 0, 0, 0, 255]), width: 3, height: 1 };
    const out = applyShadows(raster, 100);
    expect(out.data[0] - 40).toBeGreaterThan(15);
    expect(out.data[4] - 220).toBeLessThan(3);
    expect(out.data[8]).toBe(0);
    expect(applyShadows(raster, -100).data[0]).toBeLessThan(40);
  });
});

describe("autoLook", () => {
  it("brightens a dark photo and lifts its shadows", () => {
    const dark = solid(10, 10, [40, 35, 30]);
    for (let i = 0; i < 200; i += 4) dark.data.set([10, 8, 6], i);
    const look = autoLook(dark);
    expect(look.brightness).toBeGreaterThan(20);
    expect(look.shadows).toBeGreaterThan(0);
  });

  it("adds contrast to a flat photo", () => {
    const flat = solid(10, 10, [120, 110, 100]);
    for (let i = 0; i < 200; i += 4) flat.data.set([150, 140, 130], i);
    expect(autoLook(flat).contrast).toBeGreaterThan(10);
  });

  it("warms up a blue cast", () => {
    expect(autoLook(solid(4, 4, [110, 130, 180])).warmth).toBeGreaterThan(0);
  });

  it("ignores transparent pixels", () => {
    const raster = solid(2, 1, [130, 125, 115]);
    raster.data.set([0, 0, 0, 0], 0);
    expect(autoLook(raster)).toEqual(autoLook(solid(1, 1, [130, 125, 115])));
  });
});

describe("recolourDress", () => {
  // A face-coloured top half, then a blue shirt with a white wall either side of it.
  function portrait() {
    const raster = solid(40, 40, [225, 185, 160]);
    for (let y = 20; y < 40; y++) {
      for (let x = 0; x < 40; x++) {
        raster.data.set(x >= 8 && x < 32 ? [40, 70, 160] : [250, 250, 250], (y * 40 + x) * 4);
      }
    }
    return raster;
  }
  const options = { seeds: [{ x: 12, y: 35 }, { x: 28, y: 35 }], startY: 20, colour: hexToRgb("#7a1020"), tolerance: 45 };

  it("repaints the shirt only", () => {
    const out = recolourDress(portrait(), options);
    expect(pixel(out, 20, 30)).toEqual([122, 16, 32]);
    expect(pixel(out, 2, 30)).toEqual([250, 250, 250]);
    expect(pixel(out, 20, 10)).toEqual([225, 185, 160]);
  });

  it("keeps shading in the folds", () => {
    const shirt = portrait();
    shirt.data.set([20, 40, 110], (30 * 40 + 20) * 4);
    const out = recolourDress(shirt, options);
    expect(pixel(out, 20, 30)[0]).toBeLessThan(pixel(out, 22, 30)[0]);
  });

  it("does nothing when every seed is above the start line", () => {
    const raster = portrait();
    expect(recolourDress(raster, { ...options, startY: 39, seeds: [{ x: 12, y: 10 }] }).data).toEqual(raster.data);
  });
});
