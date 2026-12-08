import type { Point, Quad, Raster } from "./quad";

/** One thing lying on the scanner glass: a card, a photo, a sheet of paper. */
export interface DetectedItem {
  /** Corners as fractions of the scan, top-left first, turned so the item reads upright. */
  quad: Quad;
  /** Size in scan pixels, measured along the item's own edges. */
  width: number;
  height: number;
}

/** Each pass looks for items a different way. Faint paper on a white lid needs the second. */
const PASSES = [
  { difference: 45, join: 0.004 },
  { difference: 22, join: 0.012 },
];
/** Smaller than this fraction of the scan is dust or a speck, not an item. */
const MIN_AREA = 0.004;
/** Shorter than this fraction of the scan's longer side is a stray line. */
const MIN_SIDE = 0.02;
/** How much of its rectangle an item fills. Frames, shadows and scattered text fill very little. */
const MIN_FILL = 0.55;
const MAX_ASPECT = 12;
/** An item this much of the scan is the whole scan, so there is nothing to separate. */
const WHOLE_SCAN = 0.85;
/** Within this many degrees an item is treated as upright, to avoid blurring it by resampling. */
const UPRIGHT_DEGREES = 1.2;
/** Detection never needs print resolution. */
const WORK_DIMENSION = 1000;

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[sorted.length >> 1] ?? 0;
}

/** Averages blocks of pixels, so a print-resolution scan is cheap to search. */
function shrink(raster: Raster): { raster: Raster; factor: number } {
  const factor = Math.max(1, Math.ceil(Math.max(raster.width, raster.height) / WORK_DIMENSION));
  if (factor === 1) return { raster, factor };
  const width = Math.floor(raster.width / factor);
  const height = Math.floor(raster.height / factor);
  const data = new Uint8ClampedArray(width * height * 4);
  const count = factor * factor;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const sum = [0, 0, 0];
      for (let dy = 0; dy < factor; dy++) {
        for (let dx = 0; dx < factor; dx++) {
          const i = ((y * factor + dy) * raster.width + x * factor + dx) * 4;
          sum[0] += raster.data[i];
          sum[1] += raster.data[i + 1];
          sum[2] += raster.data[i + 2];
        }
      }
      const out = (y * width + x) * 4;
      data[out] = sum[0] / count;
      data[out + 1] = sum[1] / count;
      data[out + 2] = sum[2] / count;
      data[out + 3] = 255;
    }
  }
  return { raster: { data, width, height }, factor };
}

/** The colour of the scanner lid or glass, read from the scan's outer edge. */
function backgroundColour({ data, width, height }: Raster): [number, number, number] {
  const band = Math.max(1, Math.round(Math.min(width, height) * 0.015));
  const samples: [number[], number[], number[]] = [[], [], []];
  const add = (x: number, y: number) => {
    const i = (y * width + x) * 4;
    for (let c = 0; c < 3; c++) samples[c].push(data[i + c]);
  };
  for (let b = 0; b < band; b++) {
    for (let x = 0; x < width; x += 2) {
      add(x, b);
      add(x, height - 1 - b);
    }
    for (let y = 0; y < height; y += 2) {
      add(b, y);
      add(width - 1 - b, y);
    }
  }
  return [median(samples[0]), median(samples[1]), median(samples[2])];
}

function foregroundMask({ data, width, height }: Raster, [r, g, b]: [number, number, number], difference: number): Uint8Array {
  const mask = new Uint8Array(width * height);
  for (let i = 0; i < mask.length; i++) {
    const p = i * 4;
    if (Math.abs(data[p] - r) + Math.abs(data[p + 1] - g) + Math.abs(data[p + 2] - b) > difference) mask[i] = 1;
  }
  return mask;
}

/** Box dilation in two passes, so the text and pictures inside an item join into one solid shape. */
function dilate(mask: Uint8Array, width: number, height: number, radius: number): Uint8Array {
  const horizontal = new Uint8Array(mask.length);
  for (let y = 0; y < height; y++) {
    let last = -Infinity;
    for (let x = 0; x < width; x++) {
      if (mask[y * width + x]) {
        for (let fill = Math.max(x - radius, Math.max(0, last + 1)); fill <= x; fill++) horizontal[y * width + fill] = 1;
        last = x;
      } else if (x - last <= radius) {
        horizontal[y * width + x] = 1;
      }
    }
  }
  const result = new Uint8Array(mask.length);
  for (let x = 0; x < width; x++) {
    let last = -Infinity;
    for (let y = 0; y < height; y++) {
      if (horizontal[y * width + x]) {
        for (let fill = Math.max(y - radius, Math.max(0, last + 1)); fill <= y; fill++) result[fill * width + x] = 1;
        last = y;
      } else if (y - last <= radius) {
        result[y * width + x] = 1;
      }
    }
  }
  return result;
}

function cross(o: Point, a: Point, b: Point): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

/** Convex hull by Andrew's monotone chain. */
function convexHull(points: Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (sorted.length < 3) return sorted;
  const half = (input: Point[]) => {
    const out: Point[] = [];
    for (const point of input) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], point) <= 0) out.pop();
      out.push(point);
    }
    out.pop();
    return out;
  };
  return [...half(sorted), ...half([...sorted].reverse())];
}

interface Rect {
  centre: Point;
  /** Unit vector along the first edge, and the half-lengths along it and across it. */
  ux: number;
  uy: number;
  half1: number;
  half2: number;
  area: number;
}

/** The smallest rectangle, at any angle, that holds a convex hull: one side lies along a hull edge. */
function minAreaRect(hull: Point[]): Rect | null {
  if (hull.length < 3) return null;
  let best: Rect | null = null;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i];
    const b = hull[(i + 1) % hull.length];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length === 0) continue;
    const ux = (b.x - a.x) / length;
    const uy = (b.y - a.y) / length;
    let minU = Infinity;
    let maxU = -Infinity;
    let minV = Infinity;
    let maxV = -Infinity;
    for (const p of hull) {
      const along = (p.x - a.x) * ux + (p.y - a.y) * uy;
      const across = -(p.x - a.x) * uy + (p.y - a.y) * ux;
      if (along < minU) minU = along;
      if (along > maxU) maxU = along;
      if (across < minV) minV = across;
      if (across > maxV) maxV = across;
    }
    const area = (maxU - minU) * (maxV - minV);
    if (!best || area < best.area) {
      const midU = (minU + maxU) / 2;
      const midV = (minV + maxV) / 2;
      best = {
        centre: { x: a.x + ux * midU - uy * midV, y: a.y + uy * midU + ux * midV },
        ux,
        uy,
        half1: (maxU - minU) / 2,
        half2: (maxV - minV) / 2,
        area,
      };
    }
  }
  return best;
}

/** Corners top-left first, with the item turned to the nearest upright position and its edges kept as they lie. */
function uprightQuad(rect: Rect): { corners: Point[]; width: number; height: number; degrees: number } {
  let { ux, uy, half1: halfWidth, half2: halfHeight } = rect;
  // Pick the axis closest to horizontal, so a card lying on its side stays on its side.
  if (Math.abs(ux) < Math.abs(uy)) {
    [ux, uy] = [-uy, ux];
    [halfWidth, halfHeight] = [halfHeight, halfWidth];
  }
  if (ux < 0) {
    ux = -ux;
    uy = -uy;
  }
  const vx = -uy;
  const vy = ux;
  const { x, y } = rect.centre;
  const corner = (s: number, t: number): Point => ({ x: x + s * halfWidth * ux + t * halfHeight * vx, y: y + s * halfWidth * uy + t * halfHeight * vy });
  return {
    corners: [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)],
    width: halfWidth * 2,
    height: halfHeight * 2,
    degrees: (Math.atan2(uy, ux) * 180) / Math.PI,
  };
}

interface Candidate {
  quad: Quad;
  width: number;
  height: number;
  area: number;
  order: Point;
}

function findItems(raster: Raster, factor: number, original: Raster, pass: (typeof PASSES)[number]): Candidate[] {
  const { width, height } = raster;
  const mask = foregroundMask(raster, backgroundColour(raster), pass.difference);
  const radius = Math.max(1, Math.round(Math.max(width, height) * pass.join));
  const solid = dilate(mask, width, height, radius);
  const visited = new Uint8Array(solid.length);
  const stack = new Int32Array(solid.length);
  const found: Candidate[] = [];
  const page = width * height;

  for (let start = 0; start < solid.length; start++) {
    if (!solid[start] || visited[start]) continue;
    let size = 0;
    let pixels = 0;
    stack[size++] = start;
    visited[start] = 1;
    // The outline is read from the real pixels, so dilating doesn't inflate the item.
    const rowLeft = new Map<number, number>();
    const rowRight = new Map<number, number>();
    while (size > 0) {
      const index = stack[--size];
      const x = index % width;
      const y = (index - x) / width;
      if (mask[index]) {
        pixels++;
        if (!rowLeft.has(y) || x < rowLeft.get(y)!) rowLeft.set(y, x);
        if (!rowRight.has(y) || x + 1 > rowRight.get(y)!) rowRight.set(y, x + 1);
      }
      const neighbours = [x > 0 ? index - 1 : -1, x < width - 1 ? index + 1 : -1, y > 0 ? index - width : -1, y < height - 1 ? index + width : -1];
      for (const next of neighbours) {
        if (next >= 0 && solid[next] && !visited[next]) {
          visited[next] = 1;
          stack[size++] = next;
        }
      }
    }
    if (pixels === 0) continue;

    const points: Point[] = [];
    for (const [y, left] of rowLeft) {
      points.push({ x: left, y }, { x: rowRight.get(y)!, y: y + 1 });
    }
    const rect = minAreaRect(convexHull(points));
    if (!rect) continue;
    const { corners, width: w, height: h, degrees } = uprightQuad(rect);
    const area = w * h;
    const shortSide = Math.min(w, h);
    if (area < page * MIN_AREA || shortSide < Math.max(width, height) * MIN_SIDE) continue;
    if (Math.max(w, h) / shortSide > MAX_ASPECT || pixels / area < MIN_FILL) continue;

    // Nearly square-on items are cut with straight edges: the same pixels, without resampling blur.
    let final = corners;
    let finalWidth = w;
    let finalHeight = h;
    if (Math.abs(degrees) <= UPRIGHT_DEGREES) {
      const left = Math.min(...corners.map((p) => p.x));
      const right = Math.max(...corners.map((p) => p.x));
      const top = Math.min(...corners.map((p) => p.y));
      const bottom = Math.max(...corners.map((p) => p.y));
      final = [{ x: left, y: top }, { x: right, y: top }, { x: right, y: bottom }, { x: left, y: bottom }];
      finalWidth = right - left;
      finalHeight = bottom - top;
    }
    const scale = factor;
    found.push({
      quad: final.map((p) => ({
        x: Math.min(1, Math.max(0, (p.x * scale) / original.width)),
        y: Math.min(1, Math.max(0, (p.y * scale) / original.height)),
      })) as Quad,
      width: finalWidth * scale,
      height: finalHeight * scale,
      area,
      order: { x: Math.min(...final.map((p) => p.x)), y: Math.min(...final.map((p) => p.y)) },
    });
  }
  return found;
}

/**
 * Finds each separate item on a scan and where its edges are, in reading order: top to bottom, then left to right.
 * Returns nothing when the scan holds no clear item, or when one item is the whole scan, so the caller keeps the scan as it is.
 */
export function detectItems(raster: Raster): DetectedItem[] {
  if (raster.width < 32 || raster.height < 32) return [];
  const { raster: small, factor } = shrink(raster);
  for (const pass of PASSES) {
    const candidates = findItems(small, factor, raster, pass);
    if (candidates.length === 0) continue;
    const page = small.width * small.height;
    if (candidates.length === 1 && candidates[0].area >= page * WHOLE_SCAN) return [];
    const rowTolerance = small.height * 0.05;
    return candidates
      .sort((a, b) => (Math.abs(a.order.y - b.order.y) > rowTolerance ? a.order.y - b.order.y : a.order.x - b.order.x))
      .map(({ quad, width, height }) => ({ quad, width, height }));
  }
  return [];
}
