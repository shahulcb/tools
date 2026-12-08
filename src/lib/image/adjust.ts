import type { Raster } from "./quad";

export interface Adjustments {
  /** -100 to 100, 0 is unchanged. */
  brightness: number;
  /** -100 to 100, 0 is unchanged. */
  contrast: number;
  /** 0 to 100, 0 is unchanged. */
  sharpen: number;
}

export const NEUTRAL_ADJUSTMENTS: Adjustments = { brightness: 0, contrast: 0, sharpen: 0 };

function sharpened(source: Raster, amount: number): Uint8ClampedArray {
  const { data, width, height } = source;
  const output = new Uint8ClampedArray(data);
  const strength = (amount / 100) * 1.5;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const index = (y * width + x) * 4;
      for (let channel = 0; channel < 3; channel++) {
        const center = data[index + channel];
        const neighbours =
          data[index + channel - 4] +
          data[index + channel + 4] +
          data[index + channel - width * 4] +
          data[index + channel + width * 4];
        output[index + channel] = center + strength * (4 * center - neighbours);
      }
    }
  }
  return output;
}

/** Returns a new raster. The output buffer clamps values to 0–255. */
export function applyAdjustments(source: Raster, { brightness, contrast, sharpen }: Adjustments): Raster {
  const data = sharpen > 0 ? sharpened(source, sharpen) : new Uint8ClampedArray(source.data);
  if (brightness !== 0 || contrast !== 0) {
    const offset = brightness * 1.28;
    const factor = contrast >= 0 ? 1 + contrast / 50 : 1 + contrast / 125;
    for (let i = 0; i < data.length; i += 4) {
      data[i] = (data[i] - 128) * factor + 128 + offset;
      data[i + 1] = (data[i + 1] - 128) * factor + 128 + offset;
      data[i + 2] = (data[i + 2] - 128) * factor + 128 + offset;
    }
  }
  return { data, width: source.width, height: source.height };
}
