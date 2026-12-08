import type { Quad, Raster } from "./quad";

/** Projective transform from the unit square to a quad, using Heckbert's closed form. */
function unitSquareToQuad(quad: Quad, width: number, height: number) {
  const [x0, x1, x2, x3] = quad.map((p) => p.x * width);
  const [y0, y1, y2, y3] = quad.map((p) => p.y * height);
  const sx = x0 - x1 + x2 - x3;
  const sy = y0 - y1 + y2 - y3;
  const dx1 = x1 - x2;
  const dx2 = x3 - x2;
  const dy1 = y1 - y2;
  const dy2 = y3 - y2;
  const denominator = dx1 * dy2 - dx2 * dy1;
  const g = denominator === 0 ? 0 : (sx * dy2 - dx2 * sy) / denominator;
  const h = denominator === 0 ? 0 : (dx1 * sy - sx * dy1) / denominator;
  return {
    a: x1 - x0 + g * x1,
    b: x3 - x0 + h * x3,
    c: x0,
    d: y1 - y0 + g * y1,
    e: y3 - y0 + h * y3,
    f: y0,
    g,
    h,
  };
}

/** Extracts a quad from the source and straightens it into a width × height rectangle. */
export function warpQuad(source: Raster, quad: Quad, width: number, height: number): Raster {
  const { a, b, c, d, e, f, g, h } = unitSquareToQuad(quad, source.width, source.height);
  const output = new Uint8ClampedArray(width * height * 4);
  const maxX = source.width - 1;
  const maxY = source.height - 1;
  const src = source.data;
  const stride = source.width * 4;

  for (let row = 0; row < height; row++) {
    const v = (row + 0.5) / height;
    for (let col = 0; col < width; col++) {
      const u = (col + 0.5) / width;
      const w = g * u + h * v + 1;
      const sx = Math.min(maxX, Math.max(0, (a * u + b * v + c) / w - 0.5));
      const sy = Math.min(maxY, Math.max(0, (d * u + e * v + f) / w - 0.5));
      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const fx = sx - x0;
      const fy = sy - y0;
      const topLeft = y0 * stride + x0 * 4;
      const topRight = x0 < maxX ? topLeft + 4 : topLeft;
      const bottomLeft = y0 < maxY ? topLeft + stride : topLeft;
      const bottomRight = x0 < maxX ? bottomLeft + 4 : bottomLeft;
      const target = (row * width + col) * 4;
      for (let channel = 0; channel < 4; channel++) {
        const top = src[topLeft + channel] * (1 - fx) + src[topRight + channel] * fx;
        const bottom = src[bottomLeft + channel] * (1 - fx) + src[bottomRight + channel] * fx;
        output[target + channel] = top * (1 - fy) + bottom * fy;
      }
    }
  }
  return { data: output, width, height };
}
