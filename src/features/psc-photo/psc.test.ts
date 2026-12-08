import { describe, expect, it } from "vitest";
import type { Raster } from "@/lib/image/quad";
import { encodeUnder } from "./encode";
import { cleanSignature, inkBounds, monthsBetween, parseDate } from "./signature";
import { fitFont, stripHeight, toOutputSizes } from "./strip";

/** A fake encoder whose output grows with quality, like JPEG. */
const fakeEncoder = (bytesAtFull: number) => async (quality: number) => new Uint8Array(Math.round(bytesAtFull * quality));

describe("encodeUnder", () => {
  it("keeps top quality when it already fits", async () => {
    const result = await encodeUnder(fakeEncoder(10_000), 30_000);
    expect(result).toMatchObject({ quality: 0.95, fits: true });
  });

  it("finds the highest quality under the limit", async () => {
    const result = await encodeUnder(fakeEncoder(100_000), 30_000);
    expect(result.fits).toBe(true);
    expect(result.bytes.length).toBeLessThanOrEqual(30_000);
    expect(result.bytes.length).toBeGreaterThan(28_000);
  });

  it("reports when even the lowest quality is too big", async () => {
    const result = await encodeUnder(fakeEncoder(10_000_000), 30_000);
    expect(result.fits).toBe(false);
    expect(result.quality).toBe(0.05);
  });
});

describe("stripHeight", () => {
  it("is zero with no text, and grows with each line", () => {
    expect(stripHeight({ name: "", date: "", nameSize: 14, dateSize: 12 })).toBe(0);
    const one = stripHeight({ name: "ANU K", date: "", nameSize: 14, dateSize: 12 });
    const two = stripHeight({ name: "ANU K", date: "01-01-2026", nameSize: 14, dateSize: 12 });
    expect(one).toBeGreaterThan(14);
    expect(two).toBeGreaterThan(one);
  });
});

describe("fitFont", () => {
  it("shrinks text that's too wide, but not below a readable minimum", () => {
    expect(fitFont((size) => size * 10, 14, 200)).toBe(14);
    expect(fitFont((size) => size * 20, 14, 200)).toBe(10);
    expect(fitFont((size) => size * 1000, 14, 200)).toBe(7);
  });
});

describe("parseDate", () => {
  it("reads dd-mm-yyyy and common separators", () => {
    expect(parseDate("05-12-2026")?.getMonth()).toBe(11);
    expect(parseDate("5/1/2026")?.getDate()).toBe(5);
    expect(parseDate("05.12.2026")).not.toBeNull();
  });

  it("rejects impossible or partial dates", () => {
    expect(parseDate("31-02-2026")).toBeNull();
    expect(parseDate("2026-12-05")).toBeNull();
    expect(parseDate("12-2026")).toBeNull();
  });

  it("counts whole months", () => {
    expect(monthsBetween(new Date(2026, 0, 15), new Date(2026, 6, 14))).toBe(5);
    expect(monthsBetween(new Date(2026, 0, 15), new Date(2026, 6, 15))).toBe(6);
  });
});

describe("cleanSignature", () => {
  /** Grey paper with a strong shadow across it, and a dark-blue stroke, like a phone photo. */
  function scan(): Raster {
    const width = 200;
    const height = 100;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        const paper = 210 - (x / width) * 70;
        const ink = y >= 45 && y < 52 && x >= 40 && x < 160;
        data.set(ink ? [25, 35, 110, 255] : [paper, paper - 2, paper - 8, 255], i);
      }
    }
    return { data, width, height };
  }
  const pixel = (r: Raster, x: number, y: number) => Array.from(r.data.slice((y * r.width + x) * 4, (y * r.width + x) * 4 + 3));

  it("turns paper white on both the bright and the shadowed side", () => {
    const cleaned = cleanSignature(scan(), 100);
    for (const [x, y] of [[3, 3], [196, 96], [100, 10], [196, 50]]) {
      expect(Math.min(...pixel(cleaned, x, y))).toBeGreaterThanOrEqual(250);
    }
  });

  it("leaves almost no grey anywhere", () => {
    const cleaned = cleanSignature(scan(), 100);
    let grey = 0;
    for (let i = 0; i < cleaned.data.length; i += 4) if (cleaned.data[i] > 100 && cleaned.data[i] < 240) grey++;
    expect(grey / (cleaned.width * cleaned.height)).toBeLessThan(0.01);
  });

  it("keeps the ink dark and blue", () => {
    const [r, g, b] = pixel(cleanSignature(scan(), 100), 100, 48);
    expect(Math.max(r, g)).toBeLessThan(90);
    expect(b).toBeGreaterThan(r);
  });

  it("changes nothing at zero strength", () => {
    const original = scan();
    expect(Array.from(cleanSignature(original, 0).data)).toEqual(Array.from(original.data));
  });

  it("finds the box around the ink, ignoring shadows", () => {
    const bounds = inkBounds(scan())!;
    expect(bounds.left).toBeCloseTo(0.2, 1);
    expect(bounds.right).toBeCloseTo(0.8, 1);
    expect(bounds.top).toBeCloseTo(0.45, 1);
    expect(bounds.bottom).toBeCloseTo(0.52, 1);
  });

  it("finds no ink on blank paper", () => {
    const blank = scan();
    for (let i = 0; i < blank.data.length; i += 4) blank.data.set([200, 198, 192, 255], i);
    expect(inkBounds(blank)).toBeNull();
  });
});

describe("toOutputSizes", () => {
  it("halves the sizes typed on screen, so 25 prints as 12.5", () => {
    expect(toOutputSizes({ name: "ANU K", date: "01-01-2026", nameSize: 25, dateSize: 25 })).toEqual({
      name: "ANU K",
      date: "01-01-2026",
      nameSize: 12.5,
      dateSize: 12.5,
    });
  });

  it("keeps the default strip to a sixth of a 200 px photo", () => {
    const band = stripHeight(toOutputSizes({ name: "ANU K", date: "01-01-2026", nameSize: 25, dateSize: 25 }));
    expect(band).toBeGreaterThan(20);
    expect(band).toBeLessThan(200 / 5);
  });
});
