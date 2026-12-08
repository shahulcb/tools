import { detectCards } from "@/lib/image/detect-cards";
import type { Quad, Raster } from "@/lib/image/quad";

/** A rectangle in pixels. `right` and `bottom` are exclusive. */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Part of a page, as fractions (0–1) of its width and height. */
export interface Region {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export const WHOLE_PAGE: Region = { left: 0, top: 0, right: 1, bottom: 1 };

/** The pages of one file. Rasters are made on demand, because reading a page's pixels is the slow part. */
export interface PageSource {
  count: number;
  raster(index: number): Raster;
}

/** A CR80 card is 1.585:1. The range allows for artwork that differs a little from the standard. */
export const CARD_ASPECT = { min: 1.4, max: 1.8 };

export function toBox(region: Region, { width, height }: Raster): Box {
  return {
    left: Math.max(0, Math.round(region.left * width)),
    top: Math.max(0, Math.round(region.top * height)),
    right: Math.min(width, Math.round(region.right * width)),
    bottom: Math.min(height, Math.round(region.bottom * height)),
  };
}

export type Colour = readonly [number, number, number];
const WHITE: Colour = [255, 255, 255];

/** How far a pixel is from the background (white unless told otherwise), 0–765. */
function ink({ data, width }: Raster, x: number, y: number, background: Colour = WHITE): number {
  const i = (y * width + x) * 4;
  return Math.abs(data[i] - background[0]) + Math.abs(data[i + 1] - background[1]) + Math.abs(data[i + 2] - background[2]);
}

/** The usual (median) colour of a thin vertical strip, for finding a background that isn't white. */
export function stripColour(raster: Raster, x: number, top: number, bottom: number, halfWidth = 2): Colour {
  const channels: number[][] = [[], [], []];
  for (let y = top; y < bottom; y++) {
    for (let dx = -halfWidth; dx <= halfWidth; dx++) {
      const i = (y * raster.width + Math.min(raster.width - 1, Math.max(0, x + dx))) * 4;
      for (let c = 0; c < 3; c++) channels[c].push(raster.data[i + c]);
    }
  }
  const median = (values: number[]) => [...values].sort((a, b) => a - b)[values.length >> 1] ?? 255;
  return [median(channels[0]), median(channels[1]), median(channels[2])];
}

/**
 * The smallest box holding everything that isn't white. `sensitivity` is how far from white a pixel has to be:
 * low values catch the pale edge of a card printed on white paper, high values ignore faint shadows.
 * Rows and columns with fewer than `minCount` marked pixels are ignored, so a stray speck doesn't stretch the box.
 */
export function inkBounds(raster: Raster, region: Region = WHOLE_PAGE, sensitivity = 30, minCount = 3): Box | null {
  const area = toBox(region, raster);
  const rows = new Uint32Array(raster.height);
  const columns = new Uint32Array(raster.width);
  for (let y = area.top; y < area.bottom; y++) {
    for (let x = area.left; x < area.right; x++) {
      if (ink(raster, x, y) > sensitivity) {
        rows[y]++;
        columns[x]++;
      }
    }
  }
  let { top, bottom, left, right } = { top: -1, bottom: -1, left: -1, right: -1 };
  for (let y = area.top; y < area.bottom; y++) {
    if (rows[y] >= minCount) {
      if (top < 0) top = y;
      bottom = y + 1;
    }
  }
  for (let x = area.left; x < area.right; x++) {
    if (columns[x] >= minCount) {
      if (left < 0) left = x;
      right = x + 1;
    }
  }
  return top < 0 || left < 0 ? null : { left, top, right, bottom };
}

/** Runs of rows that hold ink, separated by blank gaps of at least `minGap` rows. */
export function inkBands(raster: Raster, sensitivity = 30, minGap = 8): { start: number; end: number }[] {
  const bands: { start: number; end: number }[] = [];
  let start = -1;
  let blank = 0;
  for (let y = 0; y < raster.height; y++) {
    let marked = 0;
    for (let x = 0; x < raster.width; x++) if (ink(raster, x, y) > sensitivity) marked++;
    if (marked >= 2) {
      if (start < 0) start = y;
      blank = 0;
    } else if (start >= 0 && ++blank >= minGap) {
      bands.push({ start, end: y - blank + 1 });
      start = -1;
    }
  }
  if (start >= 0) bands.push({ start, end: raster.height - blank });
  return bands;
}

export function boxToQuad(box: Box, { width, height }: Raster): Quad {
  const x0 = box.left / width;
  const x1 = box.right / width;
  const y0 = box.top / height;
  const y1 = box.bottom / height;
  return [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ];
}

export function aspectOf(box: Box): number {
  const width = box.right - box.left;
  const height = box.bottom - box.top;
  return Math.max(width, height) / Math.max(1, Math.min(width, height));
}

export function isCardShaped(box: Box): boolean {
  const aspect = aspectOf(box);
  return aspect >= CARD_ASPECT.min && aspect <= CARD_ASPECT.max;
}

/**
 * Runs the general card detector on one part of a page, and returns what it finds as pixel boxes on the page.
 * `joinGap` is how far apart marks can be, as a fraction of the page's longer side, and still belong to one card.
 * Lower it when something thin and dashed would otherwise join the cards into one shape.
 */
export function detectBoxesIn(raster: Raster, region: Region, joinGap = 0.006): Box[] {
  const area = toBox(region, raster);
  const width = area.right - area.left;
  const height = area.bottom - area.top;
  if (width < 16 || height < 16) return [];
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const from = ((area.top + y) * raster.width + area.left) * 4;
    data.set(raster.data.subarray(from, from + width * 4), y * width * 4);
  }
  const radius = Math.max(1, Math.round(Math.max(raster.width, raster.height) * joinGap));
  return detectCards({ data, width, height }, { radius }).map((quad) => {
    const xs = quad.map((point) => point.x * width);
    const ys = quad.map((point) => point.y * height);
    return {
      left: area.left + Math.round(Math.min(...xs)),
      right: area.left + Math.round(Math.max(...xs)),
      top: area.top + Math.round(Math.min(...ys)),
      bottom: area.top + Math.round(Math.max(...ys)),
    };
  });
}

/**
 * Stretches along one axis where most of the other axis, inside `area`, is marked. A card face is mostly marked,
 * while a dashed outline is only about half marked, so a high `minDensity` finds cards and skips dashed frames.
 */
export function denseRuns(
  raster: Raster,
  axis: "x" | "y",
  area: Box,
  { minDensity, minGap = 1, sensitivity = 30, background = WHITE }: { minDensity: number; minGap?: number; sensitivity?: number; background?: Colour },
): { start: number; end: number }[] {
  const along = axis === "x" ? [area.left, area.right] : [area.top, area.bottom];
  const across = axis === "x" ? [area.top, area.bottom] : [area.left, area.right];
  const runs: { start: number; end: number }[] = [];
  let start = -1;
  let gap = 0;
  for (let position = along[0]; position < along[1]; position++) {
    let marked = 0;
    for (let other = across[0]; other < across[1]; other++) {
      if (ink(raster, axis === "x" ? position : other, axis === "x" ? other : position, background) > sensitivity) marked++;
    }
    if (marked / Math.max(1, across[1] - across[0]) >= minDensity) {
      if (start < 0) start = position;
      gap = 0;
    } else if (start >= 0 && ++gap >= minGap) {
      runs.push({ start, end: position - gap + 1 });
      start = -1;
    }
  }
  if (start >= 0) runs.push({ start, end: along[1] - gap });
  return runs;
}

/**
 * Trims a box to the solid body of what is inside it. Thin things that stick out past the edge, such as coloured
 * bars that run a little wider than the card, fall below `minDensity` along their rows or columns and are left out.
 * Blank stretches shorter than `bridge` (a fraction of the box) are crossed, because a card can hold white areas.
 */
export function trimToSolid(raster: Raster, box: Box, { minDensity = 0.4, sensitivity = 30, bridge = 0.1 } = {}): Box {
  const widest = (runs: { start: number; end: number }[]) => runs.sort((a, b) => b.end - b.start - (a.end - a.start))[0];
  const gapAcross = (size: number) => Math.max(3, Math.round(size * bridge));
  const columns = widest(denseRuns(raster, "x", box, { minDensity, minGap: gapAcross(box.right - box.left), sensitivity }));
  const rows = widest(denseRuns(raster, "y", box, { minDensity, minGap: gapAcross(box.bottom - box.top), sensitivity }));
  return columns && rows ? { left: columns.start, right: columns.end, top: rows.start, bottom: rows.end } : box;
}
