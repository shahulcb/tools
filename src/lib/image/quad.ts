export interface Point {
  x: number;
  y: number;
}

/** Corners in order: top-left, top-right, bottom-right, bottom-left. Coordinates are 0–1 fractions of the image. */
export type Quad = [Point, Point, Point, Point];

/** Pixels in RGBA order. Structurally compatible with the browser's ImageData. */
export interface Raster {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export const FULL_QUAD: Quad = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];

/** Reassigns corners so the cropped content turns 90° clockwise. */
export function rotateQuadClockwise([tl, tr, br, bl]: Quad): Quad {
  return [bl, tl, tr, br];
}
