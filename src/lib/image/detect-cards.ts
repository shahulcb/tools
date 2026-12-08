import { rotateQuadClockwise, type Point, type Quad, type Raster } from "./quad";

/** A CR80 card is 1.585:1. The range allows for skew but excludes A4 text blocks at 1.41:1. */
const CARD_ASPECT = { min: 1.45, max: 1.8 };
/** Two cards touching end to end, along their short edges (3.17:1). */
const END_TO_END_ASPECT = { min: 2.6, max: 3.6 };
/** Two landscape cards stacked along their long edges (1.26:1, taller than wide). Stops short of A4 text blocks. */
const STACKED_ASPECT = { min: 1.15, max: 1.35 };
const MIN_AREA_FRACTION = 0.02;
const MIN_FILL = 0.5;
const FOREGROUND_THRESHOLD = 40;
/** Corners this close to their bounding box, as a fraction of its size, are an upright card rather than a tilted one. */
const UPRIGHT_TOLERANCE = 0.025;
/** An edge row or column with less foreground than this is stray pixels, such as compression noise. */
const MIN_EDGE_DENSITY = 0.05;

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[sorted.length >> 1] ?? 0;
}

function backgroundColour({ data, width, height }: Raster): [number, number, number] {
  const samples: [number[], number[], number[]] = [[], [], []];
  const add = (x: number, y: number) => {
    const index = (y * width + x) * 4;
    for (let channel = 0; channel < 3; channel++) samples[channel].push(data[index + channel]);
  };
  for (let x = 0; x < width; x += 2) {
    add(x, 0);
    add(x, height - 1);
  }
  for (let y = 0; y < height; y += 2) {
    add(0, y);
    add(width - 1, y);
  }
  return [median(samples[0]), median(samples[1]), median(samples[2])];
}

function foregroundMask(raster: Raster): Uint8Array {
  const { data, width, height } = raster;
  const [r, g, b] = backgroundColour(raster);
  const mask = new Uint8Array(width * height);
  for (let i = 0; i < mask.length; i++) {
    const p = i * 4;
    const difference = Math.abs(data[p] - r) + Math.abs(data[p + 1] - g) + Math.abs(data[p + 2] - b);
    if (difference > FOREGROUND_THRESHOLD) mask[i] = 1;
  }
  return mask;
}

/** Box dilation in two passes, so text inside a card joins into one solid shape. */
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

function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function midpoint(a: Point, b: Point): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

function quadArea(quad: Quad): number {
  let sum = 0;
  quad.forEach((p, i) => {
    const q = quad[(i + 1) % 4];
    sum += p.x * q.y - q.x * p.y;
  });
  return Math.abs(sum) / 2;
}

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/**
 * PDFs and flat scans hold upright cards, where single corner pixels are noisy and rounded corners sit inside the
 * true corner. For those, returns the bounding box with stray edge pixels trimmed. Genuinely tilted quads are unchanged.
 */
function squareUp(quad: Quad, box: Box, mask: Uint8Array, width: number): Quad {
  let { left, right, top, bottom } = box;
  const boxWidth = right - left;
  const boxHeight = bottom - top;
  const corners: Point[] = [
    { x: left, y: top },
    { x: right, y: top },
    { x: right, y: bottom },
    { x: left, y: bottom },
  ];
  const upright = quad.every(
    (p, i) =>
      Math.abs(p.x - corners[i].x) <= boxWidth * UPRIGHT_TOLERANCE &&
      Math.abs(p.y - corners[i].y) <= boxHeight * UPRIGHT_TOLERANCE,
  );
  if (!upright) return quad;

  const rowDensity = (y: number) => {
    let count = 0;
    for (let x = left; x < right; x++) count += mask[y * width + x];
    return count / (right - left);
  };
  const columnDensity = (x: number) => {
    let count = 0;
    for (let y = top; y < bottom; y++) count += mask[y * width + x];
    return count / (bottom - top);
  };
  const limit = Math.ceil(Math.min(boxWidth, boxHeight) * UPRIGHT_TOLERANCE);
  for (let i = 0; i < limit && rowDensity(top) < MIN_EDGE_DENSITY; i++) top++;
  for (let i = 0; i < limit && rowDensity(bottom - 1) < MIN_EDGE_DENSITY; i++) bottom--;
  for (let i = 0; i < limit && columnDensity(left) < MIN_EDGE_DENSITY; i++) left++;
  for (let i = 0; i < limit && columnDensity(right - 1) < MIN_EDGE_DENSITY; i++) right--;
  return [
    { x: left, y: top },
    { x: right, y: top },
    { x: right, y: bottom },
    { x: left, y: bottom },
  ];
}

/** Turns one detected shape, in pixels, into zero, one or two card quads. */
function classify(quad: Quad): Quad[] {
  const [tl, tr, br, bl] = quad;
  const width = (distance(tl, tr) + distance(bl, br)) / 2;
  const height = (distance(tl, bl) + distance(tr, br)) / 2;
  if (width === 0 || height === 0) return [];
  const aspect = Math.max(width, height) / Math.min(width, height);

  if (aspect >= CARD_ASPECT.min && aspect <= CARD_ASPECT.max) {
    return [height > width ? rotateQuadClockwise(quad) : quad];
  }
  const left = midpoint(tl, bl);
  const right = midpoint(tr, br);
  if (height > width && aspect >= STACKED_ASPECT.min && aspect <= STACKED_ASPECT.max) {
    return [
      [tl, tr, right, left],
      [left, right, br, bl],
    ];
  }
  if (aspect >= END_TO_END_ASPECT.min && aspect <= END_TO_END_ASPECT.max) {
    if (width > height) {
      const top = midpoint(tl, tr);
      const bottom = midpoint(bl, br);
      return [
        [tl, top, bottom, bl],
        [top, tr, br, bottom],
      ];
    }
    // Two portrait cards end to end: turn each to landscape.
    return [
      rotateQuadClockwise([tl, tr, right, left]),
      rotateQuadClockwise([left, right, br, bl]),
    ];
  }
  return [];
}

/**
 * Finds card-shaped regions, ordered top to bottom then left to right.
 * Works best on PDFs and flat scans. A busy photo background can defeat it, so callers need a manual fallback.
 */
export function detectCards(raster: Raster, options: { radius?: number } = {}): Quad[] {
  const { width, height } = raster;
  if (width < 16 || height < 16) return [];
  const mask = foregroundMask(raster);
  // How far apart marks can be and still count as one card. Callers working on part of a page pass the
  // radius the whole page would get, so the result doesn't depend on how the page was cut.
  const radius = options.radius ?? Math.max(2, Math.round(Math.max(width, height) * 0.006));
  const solid = dilate(mask, width, height, radius);

  const visited = new Uint8Array(solid.length);
  const stack = new Int32Array(solid.length);
  const found: { quad: Quad; order: Point }[] = [];

  for (let start = 0; start < solid.length; start++) {
    if (!solid[start] || visited[start]) continue;
    let size = 0;
    let pixels = 0;
    stack[size++] = start;
    visited[start] = 1;
    // Corners are the extremes of x+y and x-y, taken from original pixels so dilation doesn't inflate the crop.
    let tl = { value: Infinity, x: 0, y: 0 };
    let br = { value: -Infinity, x: 0, y: 0 };
    let tr = { value: -Infinity, x: 0, y: 0 };
    let bl = { value: Infinity, x: 0, y: 0 };
    const box: Box = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };

    while (size > 0) {
      const index = stack[--size];
      pixels++;
      const x = index % width;
      const y = (index - x) / width;
      if (mask[index]) {
        if (x + y < tl.value) tl = { value: x + y, x, y };
        if (x + y > br.value) br = { value: x + y, x, y };
        if (x - y > tr.value) tr = { value: x - y, x, y };
        if (x - y < bl.value) bl = { value: x - y, x, y };
        box.left = Math.min(box.left, x);
        box.right = Math.max(box.right, x + 1);
        box.top = Math.min(box.top, y);
        box.bottom = Math.max(box.bottom, y + 1);
      }
      const neighbours = [x > 0 ? index - 1 : -1, x < width - 1 ? index + 1 : -1, y > 0 ? index - width : -1, y < height - 1 ? index + width : -1];
      for (const next of neighbours) {
        if (next >= 0 && solid[next] && !visited[next]) {
          visited[next] = 1;
          stack[size++] = next;
        }
      }
    }

    if (!Number.isFinite(tl.value)) continue;
    // The far edge of a pixel is at +1, so include it in the right and bottom extents.
    const quad = squareUp(
      [
        { x: tl.x, y: tl.y },
        { x: tr.x + 1, y: tr.y },
        { x: br.x + 1, y: br.y + 1 },
        { x: bl.x, y: bl.y + 1 },
      ],
      box,
      mask,
      width,
    );
    const area = quadArea(quad);
    if (area < width * height * MIN_AREA_FRACTION || pixels / area < MIN_FILL) continue;
    for (const card of classify(quad)) {
      found.push({
        quad: card.map((p) => ({ x: p.x / width, y: p.y / height })) as Quad,
        order: { x: Math.min(...card.map((p) => p.x)), y: Math.min(...card.map((p) => p.y)) },
      });
    }
  }

  const rowTolerance = height * 0.05;
  return found
    .sort((a, b) => (Math.abs(a.order.y - b.order.y) > rowTolerance ? a.order.y - b.order.y : a.order.x - b.order.x))
    .map((item) => item.quad);
}
