export interface Encoded {
  bytes: Uint8Array;
  quality: number;
  fits: boolean;
}

const LOWEST_QUALITY = 0.05;

/**
 * Finds the highest JPEG quality that fits under `maxBytes`, by binary search.
 * `encode` is passed in so the search can be tested without a browser.
 */
export async function encodeUnder(encode: (quality: number) => Promise<Uint8Array>, maxBytes: number): Promise<Encoded> {
  const best = await encode(0.95);
  if (best.length <= maxBytes) return { bytes: best, quality: 0.95, fits: true };

  let low = LOWEST_QUALITY;
  let high = 0.95;
  let found: Encoded | null = null;
  for (let step = 0; step < 8; step++) {
    const quality = (low + high) / 2;
    const bytes = await encode(quality);
    if (bytes.length <= maxBytes) {
      found = { bytes, quality, fits: true };
      low = quality;
    } else {
      high = quality;
    }
  }
  if (found) return found;
  const smallest = await encode(LOWEST_QUALITY);
  return { bytes: smallest, quality: LOWEST_QUALITY, fits: smallest.length <= maxBytes };
}
