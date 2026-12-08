import { describe, expect, it } from "vitest";
import { applyAdjustments, NEUTRAL_ADJUSTMENTS } from "./adjust";
import { detectCards } from "./detect-cards";
import { warpQuad } from "./perspective";
import { FULL_QUAD, rotateQuadClockwise, type Quad, type Raster } from "./quad";

type Rgb = [number, number, number];

function blank(width: number, height: number, colour: Rgb = [255, 255, 255]): Raster {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    data.set([...colour, 255], i);
  }
  return { data, width, height };
}

function fillRect(raster: Raster, x: number, y: number, w: number, h: number, colour: Rgb) {
  for (let row = y; row < y + h; row++) {
    for (let col = x; col < x + w; col++) {
      raster.data.set([...colour, 255], (row * raster.width + col) * 4);
    }
  }
}

function pixel(raster: Raster, x: number, y: number) {
  return Array.from(raster.data.slice((y * raster.width + x) * 4, (y * raster.width + x) * 4 + 3));
}

function expectQuadNear(quad: Quad, x: number, y: number, w: number, h: number, tolerance = 0.005) {
  expect(quad[0].x).toBeCloseTo(x, 2);
  expect(Math.abs(quad[0].y - y)).toBeLessThan(tolerance);
  expect(Math.abs(quad[2].x - (x + w))).toBeLessThan(tolerance);
  expect(Math.abs(quad[2].y - (y + h))).toBeLessThan(tolerance);
}

describe("warpQuad", () => {
  it("copies an image unchanged for the full quad", () => {
    const source = blank(4, 4);
    fillRect(source, 0, 0, 2, 2, [200, 10, 10]);
    const output = warpQuad(source, FULL_QUAD, 4, 4);
    expect(Array.from(output.data)).toEqual(Array.from(source.data));
  });

  it("extracts only the region inside the quad", () => {
    const source = blank(100, 100);
    fillRect(source, 50, 50, 50, 50, [0, 0, 200]);
    const quad: Quad = [
      { x: 0.5, y: 0.5 },
      { x: 1, y: 0.5 },
      { x: 1, y: 1 },
      { x: 0.5, y: 1 },
    ];
    const output = warpQuad(source, quad, 20, 20);
    expect(pixel(output, 0, 0)).toEqual([0, 0, 200]);
    expect(pixel(output, 19, 19)).toEqual([0, 0, 200]);
  });

  it("corrects perspective, mapping each corner to its output corner", () => {
    const source = blank(200, 200);
    fillRect(source, 18, 28, 6, 6, [255, 0, 0]); // near top-left corner of the quad
    fillRect(source, 176, 8, 6, 6, [0, 255, 0]); // near top-right
    fillRect(source, 186, 186, 6, 6, [0, 0, 255]); // near bottom-right
    const quad: Quad = [
      { x: 0.1, y: 0.15 },
      { x: 0.9, y: 0.05 },
      { x: 0.95, y: 0.95 },
      { x: 0.05, y: 0.85 },
    ];
    const output = warpQuad(source, quad, 100, 100);
    expect(pixel(output, 1, 1)[0]).toBeGreaterThan(200);
    expect(pixel(output, 1, 1)[1]).toBeLessThan(100);
    expect(pixel(output, 98, 1)[1]).toBeGreaterThan(200);
    expect(pixel(output, 98, 1)[0]).toBeLessThan(100);
    expect(pixel(output, 98, 98)[2]).toBeGreaterThan(200);
    expect(pixel(output, 98, 98)[0]).toBeLessThan(100);
  });

  it("turns content clockwise with rotateQuadClockwise", () => {
    const source = blank(10, 10);
    fillRect(source, 0, 0, 2, 2, [255, 0, 0]);
    const output = warpQuad(source, rotateQuadClockwise(FULL_QUAD), 10, 10);
    expect(pixel(output, 9, 0)).toEqual([255, 0, 0]);
    expect(pixel(output, 0, 0)).toEqual([255, 255, 255]);
  });
});

describe("applyAdjustments", () => {
  it("leaves pixels unchanged at neutral settings", () => {
    const source = blank(3, 3, [10, 120, 240]);
    const output = applyAdjustments(source, NEUTRAL_ADJUSTMENTS);
    expect(Array.from(output.data)).toEqual(Array.from(source.data));
    expect(output.data).not.toBe(source.data);
  });

  it("brightens and clamps at the maximum", () => {
    const output = applyAdjustments(blank(1, 1, [100, 250, 0]), { ...NEUTRAL_ADJUSTMENTS, brightness: 50 });
    expect(pixel(output, 0, 0)).toEqual([164, 255, 64]);
  });

  it("pushes tones away from mid-grey with contrast", () => {
    const output = applyAdjustments(blank(1, 1, [78, 178, 128]), { ...NEUTRAL_ADJUSTMENTS, contrast: 50 });
    expect(pixel(output, 0, 0)).toEqual([28, 228, 128]);
  });

  it("sharpening raises edge contrast but leaves flat areas alone", () => {
    const source = blank(9, 9, [100, 100, 100]);
    fillRect(source, 4, 0, 5, 9, [150, 150, 150]);
    const output = applyAdjustments(source, { ...NEUTRAL_ADJUSTMENTS, sharpen: 100 });
    expect(pixel(output, 3, 4)[0]).toBeLessThan(100);
    expect(pixel(output, 4, 4)[0]).toBeGreaterThan(150);
    expect(pixel(output, 1, 4)[0]).toBe(100);
  });

  it("never changes alpha", () => {
    const source = blank(3, 3);
    source.data[3] = 7;
    const output = applyAdjustments(source, { brightness: 80, contrast: 80, sharpen: 80 });
    expect(output.data[3]).toBe(7);
  });
});

describe("detectCards", () => {
  // 800 × 1131 is A4 at the size detection runs. A card is about 326 × 206 at that scale.
  const W = 800;
  const H = 1131;

  it("finds two separate cards in reading order", () => {
    const page = blank(W, H);
    fillRect(page, 40, 100, 326, 206, [20, 40, 120]);
    fillRect(page, 430, 100, 326, 206, [120, 20, 40]);
    const cards = detectCards(page);
    expect(cards).toHaveLength(2);
    expectQuadNear(cards[0], 40 / W, 100 / H, 326 / W, 206 / H);
    expectQuadNear(cards[1], 430 / W, 100 / H, 326 / W, 206 / H);
  });

  it("orders stacked cards top first", () => {
    const page = blank(W, H);
    fillRect(page, 200, 600, 326, 206, [120, 20, 40]);
    fillRect(page, 200, 100, 326, 206, [20, 40, 120]);
    const cards = detectCards(page);
    expect(cards).toHaveLength(2);
    expect(cards[0][0].y).toBeLessThan(cards[1][0].y);
  });

  it("splits two touching cards side by side", () => {
    const page = blank(W, H);
    fillRect(page, 60, 300, 652, 206, [20, 40, 120]);
    const cards = detectCards(page);
    expect(cards).toHaveLength(2);
    expectQuadNear(cards[0], 60 / W, 300 / H, 326 / W, 206 / H);
    expectQuadNear(cards[1], 386 / W, 300 / H, 326 / W, 206 / H);
  });

  it("splits two touching cards stacked vertically, keeping them upright", () => {
    const page = blank(W, H);
    fillRect(page, 200, 200, 326, 412, [20, 40, 120]);
    const cards = detectCards(page);
    expect(cards).toHaveLength(2);
    expectQuadNear(cards[0], 200 / W, 200 / H, 326 / W, 206 / H);
    expectQuadNear(cards[1], 200 / W, 406 / H, 326 / W, 206 / H);
  });

  it("joins separate text lines inside an outlined card into one card", () => {
    const page = blank(W, H);
    fillRect(page, 100, 100, 326, 2, [0, 0, 0]);
    fillRect(page, 100, 304, 326, 2, [0, 0, 0]);
    fillRect(page, 100, 100, 2, 206, [0, 0, 0]);
    fillRect(page, 424, 100, 2, 206, [0, 0, 0]);
    for (let y = 115; y < 300; y += 8) fillRect(page, 110, y, 300, 3, [0, 0, 0]);
    expect(detectCards(page)).toHaveLength(1);
  });

  it("rotates a portrait card to landscape", () => {
    const page = blank(W, H);
    fillRect(page, 200, 200, 206, 326, [20, 40, 120]);
    const cards = detectCards(page);
    expect(cards).toHaveLength(1);
    const width = Math.hypot((cards[0][1].x - cards[0][0].x) * W, (cards[0][1].y - cards[0][0].y) * H);
    expect(width).toBeGreaterThan(300);
  });

  it("finds a skewed card on a coloured background", () => {
    const page = blank(W, H, [90, 110, 90]);
    const skew = 0.08;
    for (let row = 0; row < 206; row++) {
      fillRect(page, Math.round(200 + row * skew), 300 + row, 326, 1, [240, 240, 235]);
    }
    const cards = detectCards(page);
    expect(cards).toHaveLength(1);
    expect(cards[0][3].x).toBeGreaterThan(cards[0][0].x);
  });

  it("isn't tilted by a stray pixel near a corner", () => {
    const page = blank(W, H);
    fillRect(page, 100, 100, 326, 206, [130, 20, 40]);
    fillRect(page, 97, 305, 3, 2, [130, 20, 40]);
    const [card] = detectCards(page);
    expect(card[0].x).toBeCloseTo(card[3].x, 5);
    expect(card[1].x).toBeCloseTo(card[2].x, 5);
    expectQuadNear(card, 100 / W, 100 / H, 326 / W, 206 / H);
  });

  it("recovers true corners of a rounded card", () => {
    const page = blank(W, H);
    fillRect(page, 106, 100, 314, 206, [20, 40, 120]);
    fillRect(page, 100, 106, 326, 194, [20, 40, 120]);
    const [card] = detectCards(page);
    expectQuadNear(card, 100 / W, 100 / H, 326 / W, 206 / H);
  });

  it("ignores specks, a full text page and blank pages", () => {
    const specks = blank(W, H);
    fillRect(specks, 10, 10, 20, 12, [0, 0, 0]);
    expect(detectCards(specks)).toEqual([]);

    const letter = blank(W, H);
    fillRect(letter, 60, 60, 680, 960, [0, 0, 0]);
    expect(detectCards(letter)).toEqual([]);

    expect(detectCards(blank(W, H))).toEqual([]);
  });
});
