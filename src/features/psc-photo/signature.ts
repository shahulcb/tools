import type { Raster } from "@/lib/image/quad";

/** Brightness of each pixel, 0 to 255. */
function lumaOf({ data, width, height }: Raster): Float32Array {
  const luma = new Float32Array(width * height);
  for (let i = 0; i < luma.length; i++) luma[i] = data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114;
  return luma;
}

/**
 * Estimates the paper's brightness under every pixel. Paper is the brightest thing nearby, so each
 * block takes its 90th-percentile brightness, and pixels blend between block centres. This follows
 * shadows and uneven light across a phone photo, where one level for the whole image can't.
 */
function paperLevels(luma: Float32Array, width: number, height: number): Float32Array {
  const block = Math.max(6, Math.round(Math.min(width, height) / 10));
  const cols = Math.ceil(width / block);
  const rows = Math.ceil(height / block);
  const levels = new Float32Array(cols * rows);
  for (let by = 0; by < rows; by++) {
    for (let bx = 0; bx < cols; bx++) {
      const values: number[] = [];
      for (let y = by * block; y < Math.min(height, (by + 1) * block); y++) {
        for (let x = bx * block; x < Math.min(width, (bx + 1) * block); x++) values.push(luma[y * width + x]);
      }
      values.sort((a, b) => a - b);
      levels[by * cols + bx] = Math.max(1, values[Math.floor(values.length * 0.9)]);
    }
  }
  const paper = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    const gy = Math.min(rows - 1, Math.max(0, (y + 0.5) / block - 0.5));
    const y0 = Math.floor(gy);
    const y1 = Math.min(rows - 1, y0 + 1);
    const fy = gy - y0;
    for (let x = 0; x < width; x++) {
      const gx = Math.min(cols - 1, Math.max(0, (x + 0.5) / block - 0.5));
      const x0 = Math.floor(gx);
      const x1 = Math.min(cols - 1, x0 + 1);
      const fx = gx - x0;
      const top = levels[y0 * cols + x0] * (1 - fx) + levels[y0 * cols + x1] * fx;
      const bottom = levels[y1 * cols + x0] * (1 - fx) + levels[y1 * cols + x1] * fx;
      paper[y * width + x] = top * (1 - fy) + bottom * fy;
    }
  }
  return paper;
}

/** Relative to the local paper, at or above this counts as paper and below the second as full ink. */
const PAPER_RATIO = 0.85;
const INK_RATIO = 0.45;

/** How much ink is at each pixel, from 0 (paper) to 1 (full ink). */
function inkAmounts(raster: Raster): Float32Array {
  const luma = lumaOf(raster);
  const paper = paperLevels(luma, raster.width, raster.height);
  const ink = new Float32Array(luma.length);
  for (let i = 0; i < luma.length; i++) {
    ink[i] = Math.max(0, Math.min(1, (PAPER_RATIO - luma[i] / paper[i]) / (PAPER_RATIO - INK_RATIO)));
  }
  return ink;
}

/**
 * Makes paper pure white and ink dark, as a scanner would. `strength` 0 leaves the image alone and
 * 100 cleans fully. Ink keeps its own colour, corrected for any shadow it sat in.
 */
export function cleanSignature(source: Raster, strength: number): Raster {
  const { data, width, height } = source;
  const output = new Uint8ClampedArray(data);
  if (strength <= 0) return { data: output, width, height };
  const amount = strength / 100;
  const luma = lumaOf(source);
  const paper = paperLevels(luma, width, height);
  for (let i = 0; i < luma.length; i++) {
    const ink = Math.max(0, Math.min(1, (PAPER_RATIO - luma[i] / paper[i]) / (PAPER_RATIO - INK_RATIO)));
    const weight = Math.pow(ink, 0.7);
    for (let channel = 0; channel < 3; channel++) {
      const original = data[i * 4 + channel];
      const evened = Math.min(255, (original / paper[i]) * 255);
      const cleaned = 255 - (255 - evened) * weight;
      output[i * 4 + channel] = Math.round(original + (cleaned - original) * amount);
    }
  }
  return { data: output, width, height };
}

/** The box around the ink, in pixels, ignoring rows and columns with only a stray dark pixel. Null if there's no ink. */
function inkBox(ink: Float32Array, width: number, height: number): { left: number; top: number; right: number; bottom: number } | null {
  const rowCounts = new Uint32Array(height);
  const colCounts = new Uint32Array(width);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (ink[y * width + x] > 0.5) {
        rowCounts[y]++;
        colCounts[x]++;
      }
    }
  }
  const minimum = 2;
  const first = (counts: Uint32Array) => counts.findIndex((count) => count >= minimum);
  const last = (counts: Uint32Array) => {
    for (let i = counts.length - 1; i >= 0; i--) if (counts[i] >= minimum) return i;
    return -1;
  };
  const top = first(rowCounts);
  const left = first(colCounts);
  if (top < 0 || left < 0) return null;
  return { left, top, right: last(colCounts) + 1, bottom: last(rowCounts) + 1 };
}

/**
 * The box around the ink, as fractions of the image, so the frame can fit the signature rather than
 * the whole photo. Rows and columns with only a stray dark pixel are ignored. Null if there's no ink.
 */
export function inkBounds(raster: Raster): { left: number; top: number; right: number; bottom: number } | null {
  const { width, height } = raster;
  const box = inkBox(inkAmounts(raster), width, height);
  return box && { left: box.left / width, top: box.top / height, right: box.right / width, bottom: box.bottom / height };
}

/** Room left around the ink, as a fraction of the signature's longer side. */
const CUTOUT_PADDING = 0.04;
/** A signature is thin strokes. A box that is mostly dark is a photo or a blob, not a signature. */
const MAX_INK_COVERAGE = 0.6;
/** Pixels this dark, in absolute terms, are plainly dark whatever the paper around them. */
const DARK_LUMA = 100;
/** Marks smaller than this share of all the ink, and a few pixels at least, are dust rather than strokes. */
const SPECK_SHARE = 0.004;
const SPECK_PIXELS = 8;

/** Clears isolated tiny marks from the ink map, so a speck of dust doesn't stretch the crop. */
function dropSpecks(ink: Float32Array, width: number, height: number) {
  const inked = (index: number) => ink[index] > 0.5;
  const seen = new Uint8Array(ink.length);
  const components: number[][] = [];
  let total = 0;
  for (let start = 0; start < ink.length; start++) {
    if (!inked(start) || seen[start]) continue;
    const members: number[] = [];
    const stack = [start];
    seen[start] = 1;
    while (stack.length > 0) {
      const index = stack.pop()!;
      members.push(index);
      const x = index % width;
      const y = (index - x) / width;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const next = ny * width + nx;
          if (inked(next) && !seen[next]) {
            seen[next] = 1;
            stack.push(next);
          }
        }
      }
    }
    components.push(members);
    total += members.length;
  }
  const smallest = Math.max(SPECK_PIXELS, total * SPECK_SHARE);
  for (const members of components) {
    if (members.length >= smallest) continue;
    for (const index of members) ink[index] = 0;
  }
}

/** Below this much ink a pixel is paper and stays fully transparent. */
const FAINTEST_INK = 0.04;

/**
 * Cuts a signature out of a photo of one. It trims to the ink with a little room around it, and makes the paper
 * transparent so the signature can sit on a form without a white box covering the lines. Ink keeps its own colour,
 * corrected for any shadow it lay in. Returns null when there is no ink, or the picture isn't a signature.
 */
export function signatureCutout(source: Raster): Raster | null {
  const { data, width, height } = source;
  const luma = lumaOf(source);
  const paper = paperLevels(luma, width, height);
  const ink = new Float32Array(luma.length);
  for (let i = 0; i < luma.length; i++) ink[i] = Math.max(0, Math.min(1, (PAPER_RATIO - luma[i] / paper[i]) / (PAPER_RATIO - INK_RATIO)));

  dropSpecks(ink, width, height);
  const box = inkBox(ink, width, height);
  if (!box) return null;
  const pad = Math.max(2, Math.round(Math.max(box.right - box.left, box.bottom - box.top) * CUTOUT_PADDING));
  const left = Math.max(0, box.left - pad);
  const top = Math.max(0, box.top - pad);
  const right = Math.min(width, box.right + pad);
  const bottom = Math.min(height, box.bottom + pad);
  const outWidth = right - left;
  const outHeight = bottom - top;

  // Strokes leave most of their box empty. A box that is mostly ink, or mostly plainly dark, is a photo or a blob.
  let marked = 0;
  let dark = 0;
  for (let y = box.top; y < box.bottom; y++) {
    for (let x = box.left; x < box.right; x++) {
      const i = y * width + x;
      if (ink[i] > 0.5) marked++;
      if (luma[i] < DARK_LUMA) dark++;
    }
  }
  if (Math.max(marked, dark) / ((box.right - box.left) * (box.bottom - box.top)) > MAX_INK_COVERAGE) return null;

  const output = new Uint8ClampedArray(outWidth * outHeight * 4);
  for (let y = 0; y < outHeight; y++) {
    for (let x = 0; x < outWidth; x++) {
      const i = (top + y) * width + (left + x);
      const weight = Math.pow(ink[i], 0.7);
      const target = (y * outWidth + x) * 4;
      if (weight < FAINTEST_INK) continue;
      for (let channel = 0; channel < 3; channel++) {
        const evened = Math.min(255, (data[i * 4 + channel] / paper[i]) * 255);
        // Where ink and paper blend at an edge, work back to the ink's own colour.
        output[target + channel] = Math.round(Math.max(0, Math.min(255, 255 - (255 - evened) / Math.max(weight, 0.05))));
      }
      output[target + 3] = Math.round(weight * 255);
    }
  }
  return { data: output, width: outWidth, height: outHeight };
}

/** Parses dd-mm-yyyy, the format Kerala PSC uses, rejecting impossible dates. */
export function parseDate(text: string): Date | null {
  const match = /^(\d{1,2})[-./](\d{1,2})[-./](\d{4})$/.exec(text.trim());
  if (!match) return null;
  const [day, month, year] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? date : null;
}

/** Whole months between two dates, counting only completed months. */
export function monthsBetween(from: Date, to: Date): number {
  let months = (to.getFullYear() - from.getFullYear()) * 12 + (to.getMonth() - from.getMonth());
  if (to.getDate() < from.getDate()) months--;
  return months;
}
