import { describe, expect, it } from "vitest";
import { detectItems } from "./detect-items";
import type { Quad, Raster } from "./quad";

type Rgb = [number, number, number];
const W = 1000;
const H = 1400;

function scan(lid: Rgb = [20, 20, 20]): Raster {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) data.set([...lid, 255], i * 4);
  return { data, width: W, height: H };
}

/** Paints a rectangle centred on (cx, cy), turned by `degrees`, with a little stripe pattern standing in for print. */
function item(raster: Raster, cx: number, cy: number, w: number, h: number, colour: Rgb, degrees = 0, stripes: Rgb | null = [255, 255, 255]) {
  const angle = (degrees * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const reach = Math.ceil(Math.hypot(w, h) / 2) + 2;
  for (let y = Math.max(0, Math.round(cy - reach)); y < Math.min(raster.height, Math.round(cy + reach)); y++) {
    for (let x = Math.max(0, Math.round(cx - reach)); x < Math.min(raster.width, Math.round(cx + reach)); x++) {
      const dx = x - cx;
      const dy = y - cy;
      const u = dx * cos + dy * sin;
      const v = -dx * sin + dy * cos;
      if (Math.abs(u) <= w / 2 && Math.abs(v) <= h / 2) {
        const stripe = stripes && Math.floor((v + h / 2) / 18) % 3 === 0 && Math.abs(u) < w / 2 - 14;
        raster.data.set([...(stripe ? stripes : colour), 255], (y * raster.width + x) * 4);
      }
    }
  }
}

function box(quad: Quad) {
  const xs = quad.map((p) => p.x * W);
  const ys = quad.map((p) => p.y * H);
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
}

const near = (actual: number, expected: number, tolerance = 4) => expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance);

describe("detectItems", () => {
  it("finds each separate item on a dark lid, in reading order", () => {
    const page = scan();
    item(page, 250, 220, 340, 215, [200, 190, 150]); // card, top left
    item(page, 700, 230, 340, 215, [60, 120, 200]); // card, top right
    item(page, 300, 700, 140, 180, [180, 140, 120]); // photo, below
    const items = detectItems(page);
    expect(items).toHaveLength(3);
    const [first, second, third] = items.map((found) => box(found.quad));
    near(first.left, 80);
    near(first.right, 420);
    near(first.top, 112);
    near(first.bottom, 328);
    near(second.left, 530);
    near(second.right, 870);
    near(third.left, 230);
    near(third.right, 370);
    near(third.top, 610);
    expect(items[0].width).toBeCloseTo(340, -1);
    expect(items[0].height).toBeCloseTo(215, -1);
  });

  it("keeps an item whole when the print inside it is white", () => {
    const page = scan();
    item(page, 500, 400, 600, 380, [190, 60, 60], 0, [255, 255, 255]);
    expect(detectItems(page)).toHaveLength(1);
  });

  it("straightens an item that was put down crooked, and reports its true size", () => {
    const page = scan();
    item(page, 500, 600, 340, 215, [200, 190, 150], 7);
    const [found] = detectItems(page);
    expect(found).toBeDefined();
    near(found.width, 340, 6);
    near(found.height, 215, 6);
    // Its corners follow the tilted edges, so cutting along them gives an upright card.
    const [topLeft, topRight] = found.quad;
    const slope = ((topRight.y - topLeft.y) * H) / ((topRight.x - topLeft.x) * W);
    expect((Math.atan(slope) * 180) / Math.PI).toBeCloseTo(7, 0);
  });

  it("keeps a card that lies on its side as a tall item", () => {
    const page = scan();
    item(page, 500, 600, 215, 340, [200, 190, 150]);
    const [found] = detectItems(page);
    expect(found.height).toBeGreaterThan(found.width);
  });

  it("finds colourful items on a white lid", () => {
    const page = scan([255, 255, 255]);
    item(page, 280, 260, 340, 215, [70, 110, 200], 0, [240, 240, 255]);
    item(page, 720, 260, 140, 180, [60, 160, 90], 0, [250, 250, 250]);
    expect(detectItems(page)).toHaveLength(2);
  });

  it("finds faint paper on a white lid with a second, more sensitive look", () => {
    const page = scan([255, 255, 255]);
    item(page, 500, 600, 620, 800, [246, 246, 244], 0, [120, 120, 120]);
    const items = detectItems(page);
    expect(items).toHaveLength(1);
    near(items[0].width, 620, 14);
  });

  it("leaves a scan alone when one item fills it", () => {
    const page = scan();
    item(page, 500, 700, 990, 1390, [235, 235, 230]);
    expect(detectItems(page)).toEqual([]);
  });

  it("ignores specks, a shadow frame and an empty lid", () => {
    expect(detectItems(scan())).toEqual([]);
    const page = scan([255, 255, 255]);
    for (let i = 0; i < 40; i++) item(page, 60 + i * 22, 900, 3, 3, [120, 120, 120], 0, null);
    // A dark frame along the edge of the glass, as many scanners leave.
    for (let t = 0; t < 12; t++) {
      for (let x = 0; x < W; x++) page.data.set([70, 70, 70, 255], (t * W + x) * 4);
      for (let y = 0; y < H; y++) page.data.set([70, 70, 70, 255], (y * W + t) * 4);
    }
    expect(detectItems(page)).toEqual([]);
  });

  it("returns nothing for a tiny image", () => {
    expect(detectItems({ data: new Uint8ClampedArray(16 * 16 * 4), width: 16, height: 16 })).toEqual([]);
  });
});
