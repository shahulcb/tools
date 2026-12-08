import type { Point, Raster } from "@/lib/image/quad";

const luma = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/**
 * Lightens (positive) or deepens (negative) dark areas, -100 to 100, leaving highlights alone.
 * Channels scale together, so colours keep their hue. Returns a new raster.
 */
export function applyShadows(source: Raster, amount: number): Raster {
  const data = new Uint8ClampedArray(source.data);
  if (amount !== 0) {
    const strength = (amount / 100) * 90;
    for (let i = 0; i < data.length; i += 4) {
      const y = luma(data[i], data[i + 1], data[i + 2]);
      if (y < 1) continue;
      const level = y / 255;
      // Peaks in the shadows, fades out by the highlights, and leaves pure black black.
      const lift = strength * (1 - level) ** 2 * Math.sqrt(level);
      const factor = Math.max(0, (y + lift) / y);
      data[i] *= factor;
      data[i + 1] *= factor;
      data[i + 2] *= factor;
    }
  }
  return { data, width: source.width, height: source.height };
}

export interface AutoLook {
  brightness: number;
  contrast: number;
  shadows: number;
  saturation: number;
  warmth: number;
}

/** Target average brightness for a well-lit portrait. */
const TARGET_MEAN = 135;
/** Spread between the darkest and brightest 2% that reads as natural contrast. */
const TARGET_SPREAD = 215;

/**
 * Suggests slider values from the photo's own levels. Pixels with low alpha (removed background) are ignored,
 * so the suggestion is for the person, not the backdrop. The values match the brightness and contrast maths in
 * applyAdjustments and the warmth maths in applyTone.
 */
export function autoLook({ data }: Raster): AutoLook {
  const histogram = new Uint32Array(256);
  let count = 0;
  let sumY = 0;
  let sumR = 0;
  let sumB = 0;
  let sumChroma = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const y = luma(r, g, b);
    histogram[Math.round(y)]++;
    count++;
    sumY += y;
    sumR += r;
    sumB += b;
    sumChroma += Math.max(r, g, b) - Math.min(r, g, b);
  }
  if (count === 0) return { brightness: 0, contrast: 0, shadows: 0, saturation: 0, warmth: 0 };

  const percentile = (fraction: number) => {
    const target = count * fraction;
    let seen = 0;
    for (let level = 0; level < 256; level++) {
      seen += histogram[level];
      if (seen >= target) return level;
    }
    return 255;
  };
  const low = percentile(0.02);
  const high = percentile(0.98);
  const dark = percentile(0.1);
  const mean = sumY / count;

  const shadows = dark < 50 ? Math.round(clamp((50 - dark) * 1.5, 0, 60)) : 0;
  const factor = clamp(TARGET_SPREAD / Math.max(1, high - low), 0.85, 1.4);
  const contrast = Math.round(factor >= 1 ? (factor - 1) * 50 : (factor - 1) * 125);
  // Shadows lift the average a little, roughly a tenth of their amount.
  const meanAfter = (mean + shadows * 0.1 - 128) * factor + 128;
  const brightness = Math.round(clamp((TARGET_MEAN - meanAfter) / 1.28, -40, 40));

  // Skin and most indoor scenes sit a little warm. A strong lean either way is a colour cast.
  const cast = sumR / count - sumB / count - 18;
  const warmth = Math.abs(cast) > 6 ? Math.round(clamp(-cast / 0.6, -30, 30)) : 0;
  const chroma = sumChroma / count;
  const saturation = chroma < 18 ? 15 : chroma > 90 ? -10 : 0;

  return { brightness, contrast, shadows, saturation, warmth };
}

export interface DressRecolour {
  /** Points known to be on the clothes, in raster pixels. */
  seeds: Point[];
  /** Rows above this are never changed, which protects the face. */
  startY: number;
  colour: [number, number, number];
  /** 0 to 100. Higher takes in more shades of the original colour. */
  tolerance: number;
}

const SAMPLE_RADIUS = 3;

function toYcc(r: number, g: number, b: number): [number, number, number] {
  return [luma(r, g, b), -0.1687 * r - 0.3313 * g + 0.5 * b, 0.5 * r - 0.4187 * g - 0.0813 * b];
}

export function hexToRgb(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.replace("#", "").padEnd(6, "0").slice(0, 6), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

/**
 * Repaints the clothes by growing a region outwards from the seeds through similar colours, then shifting it to
 * the new colour while keeping its folds and shading. No model is involved, so plain clothes work best.
 * Transparent pixels (removed background) are never included. Returns a new raster.
 */
export function recolourDress(source: Raster, { seeds, startY, colour, tolerance }: DressRecolour): Raster {
  const { width, height } = source;
  const data = new Uint8ClampedArray(source.data);
  const top = Math.max(0, Math.ceil(startY));
  const at = (x: number, y: number) => (y * width + x) * 4;

  // The reference colour is the median around each usable seed, so a stray button or shadow doesn't throw it off.
  const samples: [number, number, number][] = [];
  const starts: number[] = [];
  for (const seed of seeds) {
    const sx = Math.round(clamp(seed.x, 0, width - 1));
    const sy = Math.round(clamp(seed.y, 0, height - 1));
    if (sy < top || data[at(sx, sy) + 3] < 128) continue;
    const channels: number[][] = [[], [], []];
    for (let y = Math.max(top, sy - SAMPLE_RADIUS); y <= Math.min(height - 1, sy + SAMPLE_RADIUS); y++) {
      for (let x = Math.max(0, sx - SAMPLE_RADIUS); x <= Math.min(width - 1, sx + SAMPLE_RADIUS); x++) {
        const i = at(x, y);
        for (let c = 0; c < 3; c++) channels[c].push(data[i + c]);
      }
    }
    const median = channels.map((values) => values.sort((a, b) => a - b)[values.length >> 1]) as [number, number, number];
    samples.push(median);
    starts.push(sy * width + sx);
  }
  if (samples.length === 0) return { data, width, height };
  const reference = [0, 1, 2].map((c) => samples.reduce((sum, sample) => sum + sample[c], 0) / samples.length) as [number, number, number];
  const [refY, refCb, refCr] = toYcc(...reference);

  // Brightness counts for less than colour, because folds and shadows change it across the same cloth.
  const threshold = 12 + clamp(tolerance, 0, 100) * 0.9;
  const distance = new Float32Array(width * height).fill(Infinity);
  for (let y = top; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = at(x, y);
      if (data[i + 3] < 128) continue;
      const [py, pcb, pcr] = toYcc(data[i], data[i + 1], data[i + 2]);
      distance[y * width + x] = Math.hypot((py - refY) * 0.45, pcb - refCb, pcr - refCr);
    }
  }

  const inside = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let head = 0;
  let tail = 0;
  for (const start of starts) {
    if (inside[start] || distance[start] > threshold) continue;
    inside[start] = 1;
    queue[tail++] = start;
  }
  while (head < tail) {
    const index = queue[head++];
    const x = index % width;
    const neighbours = [x > 0 ? index - 1 : -1, x < width - 1 ? index + 1 : -1, index - width, index + width];
    for (const next of neighbours) {
      if (next < 0 || next >= width * height || inside[next] || distance[next] > threshold) continue;
      inside[next] = 1;
      queue[tail++] = next;
    }
  }
  if (tail === 0) return { data, width, height };

  // A soft weight near the threshold, then a small blur, so the new colour blends into the edges.
  const weight = new Float32Array(width * height);
  const solid = threshold * 0.6;
  for (let i = 0; i < weight.length; i++) {
    if (inside[i]) weight[i] = distance[i] <= solid ? 1 : 1 - (distance[i] - solid) / (threshold - solid);
  }
  const soft = new Float32Array(width * height);
  for (let y = top; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < top || yy >= height) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= width) continue;
          sum += weight[yy * width + xx];
          n++;
        }
      }
      soft[y * width + x] = sum / n;
    }
  }

  for (let y = top; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const w = soft[y * width + x];
      if (w <= 0) continue;
      const i = at(x, y);
      const shade = (luma(data[i], data[i + 1], data[i + 2]) - refY) * 0.8;
      for (let c = 0; c < 3; c++) data[i + c] = data[i + c] * (1 - w) + (colour[c] + shade) * w;
    }
  }
  return { data, width, height };
}

/** Enough to firm up a soft phone photo without drawing halos around the hair. */
const ENHANCE_SHARPEN = 25;

/** One-click enhancement: levels, shadows and colour from the photo itself, plus a light sharpen. */
export function autoEnhance(raster: Raster) {
  const { brightness, contrast, shadows, saturation, warmth } = autoLook(raster);
  return {
    adjustments: { brightness, contrast, sharpen: ENHANCE_SHARPEN },
    tone: { hue: 0, saturation, warmth },
    shadows,
  };
}
