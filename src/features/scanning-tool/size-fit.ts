/** How a scan was made small enough, so the person can be told. */
export interface FitResult {
  bytes: Uint8Array;
  /** 1 is the full resolution; smaller means the picture was made smaller. */
  scale: number;
  /** JPEG and WebP quality used, 0 to 1. PNG has none, so it reports 1. */
  quality: number;
  /** False when even the smallest version tried was over the limit. */
  fits: boolean;
}

/** Quality is lowered first, but never below this: under it a page of text starts to smear. */
export const QUALITY_FLOOR = 0.45;
export const QUALITY_TOP = 0.92;
/** A document picture shorter than this on its longer side is too small to read, so resolution is never lowered past it. */
export const MIN_LONG_SIDE = 600;
/** Below this share of the original resolution there is no point going on, whatever the picture. */
const MIN_SCALE = 0.15;
const SCALE_ATTEMPTS = 9;
const QUALITY_STEPS = 6;

/**
 * Makes a file fit under `maxBytes`, as good as it can be. `measure` makes the file at a resolution (`scale`, 1 being
 * the original) and a quality, and returns its bytes. It is passed in, so this can be tested without a browser.
 *
 * It keeps the original if it already fits. Otherwise it lowers the quality, down to a floor, and only then the resolution,
 * because a smaller picture at good quality reads better than a full-size one that is smeared. When it finds a resolution
 * that fits at the floor quality, it raises the quality again as far as the limit allows. A lossless format (`lossy: false`)
 * has no quality, so only the resolution is lowered.
 */
export async function fitToSize(
  measure: (scale: number, quality: number) => Promise<Uint8Array>,
  maxBytes: number,
  { lossy, longSide }: { lossy: boolean; longSide: number },
): Promise<FitResult> {
  const top = lossy ? QUALITY_TOP : 1;
  const floor = lossy ? QUALITY_FLOOR : 1;
  const original = await measure(1, top);
  if (original.length <= maxBytes) return { bytes: original, scale: 1, quality: top, fits: true };

  const smallest = Math.min(1, Math.max(MIN_SCALE, MIN_LONG_SIDE / Math.max(1, longSide)));

  /** Raises the quality as high as the limit allows at this resolution, given that the floor already fits. */
  async function polish(scale: number, atFloor: Uint8Array): Promise<FitResult> {
    let best: FitResult = { bytes: atFloor, scale, quality: floor, fits: true };
    if (!lossy) return best;
    let low = floor;
    let high = top;
    for (let step = 0; step < QUALITY_STEPS; step++) {
      const quality = (low + high) / 2;
      const bytes = await measure(scale, quality);
      if (bytes.length <= maxBytes) {
        best = { bytes, scale, quality, fits: true };
        low = quality;
      } else {
        high = quality;
      }
    }
    return best;
  }

  let scale = 1;
  let current = lossy ? await measure(1, floor) : original;
  if (current.length <= maxBytes) return polish(1, current);

  for (let attempt = 0; attempt < SCALE_ATTEMPTS; attempt++) {
    // File size follows the number of pixels, which follows the square of the scale, so aim a little under the limit.
    const aimed = scale * Math.sqrt(maxBytes / current.length) * 0.94;
    const next = Math.max(smallest, Math.min(scale * 0.92, aimed));
    if (next >= scale - 1e-3) break;
    scale = next;
    current = await measure(scale, floor);
    if (current.length <= maxBytes) return polish(scale, current);
    if (scale <= smallest + 1e-3) break;
  }
  return { bytes: current, scale, quality: floor, fits: false };
}
