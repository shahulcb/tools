import type { Raster } from "./quad";

export interface Tone {
  /** -180 to 180 degrees. */
  hue: number;
  /** -100 (grey) to 100, 0 is unchanged. */
  saturation: number;
  /** -100 (cooler) to 100 (warmer), 0 is unchanged. For skin-tone touch-up. */
  warmth: number;
}

export const NEUTRAL_TONE: Tone = { hue: 0, saturation: 0, warmth: 0 };

const LUMA = [0.2126, 0.7152, 0.0722] as const;

/** Colour matrix for hue rotation and saturation, keeping brightness (the same model as CSS filters). */
function colourMatrix(hue: number, saturation: number): number[] {
  const angle = (hue * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const [r, g, b] = LUMA;
  const rotate = [
    r + cos * (1 - r) - sin * r, g - cos * g - sin * g, b - cos * b + sin * (1 - b),
    r - cos * r + sin * 0.143, g + cos * (1 - g) + sin * 0.14, b - cos * b - sin * 0.283,
    r - cos * r - sin * (1 - r), g - cos * g + sin * g, b + cos * (1 - b) + sin * b,
  ];
  const s = 1 + saturation / 100;
  const saturate = [
    r + (1 - r) * s, g - g * s, b - b * s,
    r - r * s, g + (1 - g) * s, b - b * s,
    r - r * s, g - g * s, b + (1 - b) * s,
  ];
  const out: number[] = [];
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      let sum = 0;
      for (let k = 0; k < 3; k++) sum += saturate[row * 3 + k] * rotate[k * 3 + col];
      out.push(sum);
    }
  }
  return out;
}

/** Returns a new raster. Alpha is left alone. */
export function applyTone(source: Raster, { hue, saturation, warmth }: Tone): Raster {
  const data = new Uint8ClampedArray(source.data);
  if (hue === 0 && saturation === 0 && warmth === 0) {
    return { data, width: source.width, height: source.height };
  }
  const m = colourMatrix(hue, saturation);
  const warmShift = warmth * 0.3;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    data[i] = m[0] * r + m[1] * g + m[2] * b + warmShift;
    data[i + 1] = m[3] * r + m[4] * g + m[5] * b;
    data[i + 2] = m[6] * r + m[7] * g + m[8] * b - warmShift;
  }
  return { data, width: source.width, height: source.height };
}
