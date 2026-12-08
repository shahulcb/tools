/** Encodes the image at a scale (1 is full size) and JPEG quality (0 to 1). */
export type Encoder = (scale: number, quality: number) => Promise<Uint8Array>;

export interface FitResult {
  bytes: Uint8Array;
  scale: number;
  quality: number;
  /** False when even the smallest version tried is over the budget. */
  fits: boolean;
}

const MIN_QUALITY = 0.35;
const QUALITY_STEPS = 6;
const MAX_RESIZES = 8;
const MIN_SCALE = 0.05;

/**
 * Finds the best-looking version of an image that fits in `maxBytes`. Quality is lowered first,
 * because that keeps text sharp longer than shrinking does. Only when the lowest quality is still
 * too big is the picture made smaller, by the amount the file size suggests.
 */
export async function fitToBudget(encode: Encoder, maxBytes: number, maxQuality: number): Promise<FitResult> {
  let scale = 1;
  let smallest: FitResult | null = null;
  for (let attempt = 0; attempt <= MAX_RESIZES; attempt++) {
    const best = await encode(scale, maxQuality);
    if (best.length <= maxBytes) return { bytes: best, scale, quality: maxQuality, fits: true };
    const worst = await encode(scale, MIN_QUALITY);
    if (!smallest || worst.length < smallest.bytes.length) smallest = { bytes: worst, scale, quality: MIN_QUALITY, fits: false };

    if (worst.length <= maxBytes) {
      // Binary search for the highest quality that fits.
      let low = MIN_QUALITY;
      let high = maxQuality;
      let found: FitResult = { bytes: worst, scale, quality: MIN_QUALITY, fits: true };
      for (let step = 0; step < QUALITY_STEPS; step++) {
        const middle = (low + high) / 2;
        const bytes = await encode(scale, middle);
        if (bytes.length <= maxBytes) {
          found = { bytes, scale, quality: middle, fits: true };
          low = middle;
        } else {
          high = middle;
        }
      }
      return found;
    }
    // File size follows the pixel count, so shrink each side by the square root, with a little room.
    const next = scale * Math.sqrt(maxBytes / worst.length) * 0.9;
    if (next < MIN_SCALE) break;
    scale = next;
  }
  return smallest!;
}
