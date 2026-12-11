import { canvasToDetectionRaster, canvasToRaster, paintRaster } from "@/lib/image/canvas";
import { detectItems } from "@/lib/image/detect-items";
import { warpQuad } from "@/lib/image/perspective";
import { detectFace } from "@/lib/vision/face";
import { withMeasuredCrown } from "./crown";
import type { FaceGeometry } from "./geometry";
import { pickPrints } from "./prints";

export interface AutoCropped {
  /** The printed photo cut out of its surroundings, or the upload itself when there is none. */
  source: HTMLCanvasElement;
  face: FaceGeometry | null;
  faceCount: number;
}

/** Where the picture starts inside a white print border, as a fraction of the print's width and height. */
const BORDER_INSET = { x: 0.09, y: 0.08 };
/** The outer ring must be at least this bright, and this much brighter than the middle, to count as a border. */
const BORDER_LUMA = { min: 185, lead: 25 };

/** Photo studios print on paper with a white edge, and a black hairline sits just inside it. */
export function hasWhiteBorder(pixels: Uint8ClampedArray, width: number, height: number): boolean {
  const ring = Math.max(1, Math.round(Math.min(width, height) * 0.03));
  let edge = 0;
  let edgeCount = 0;
  let middle = 0;
  let middleCount = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const luma = 0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2];
      if (x < ring || y < ring || x >= width - ring || y >= height - ring) {
        edge += luma;
        edgeCount++;
      } else if (x > width * 0.3 && x < width * 0.7 && y > height * 0.3 && y < height * 0.7) {
        middle += luma;
        middleCount++;
      }
    }
  }
  if (edgeCount === 0 || middleCount === 0) return false;
  return edge / edgeCount >= BORDER_LUMA.min && edge / edgeCount - middle / middleCount >= BORDER_LUMA.lead;
}

function withoutBorder(cut: HTMLCanvasElement): HTMLCanvasElement {
  const small = document.createElement("canvas");
  small.width = 80;
  small.height = Math.max(1, Math.round((80 * cut.height) / cut.width));
  const context = small.getContext("2d", { willReadFrequently: true });
  if (!context) return cut;
  context.drawImage(cut, 0, 0, small.width, small.height);
  if (!hasWhiteBorder(context.getImageData(0, 0, small.width, small.height).data, small.width, small.height)) return cut;

  const x = Math.round(cut.width * BORDER_INSET.x);
  const y = Math.round(cut.height * BORDER_INSET.y);
  const inner = document.createElement("canvas");
  inner.width = cut.width - 2 * x;
  inner.height = cut.height - 2 * y;
  inner.getContext("2d")?.drawImage(cut, x, y, inner.width, inner.height, 0, 0, inner.width, inner.height);
  return inner;
}

/** How far the backdrop is continued above and beside a cut-out print, as a fraction of its size. */
const EXTEND = { top: 0.35, side: 0.25 };

/**
 * A print is trimmed close to the head, so there is little room to centre the face. The plain backdrop is
 * continued upwards and sideways by stretching its outermost row and columns. The bottom is left alone.
 */
export function extendBackdrop(cut: HTMLCanvasElement): HTMLCanvasElement {
  const top = Math.round(cut.height * EXTEND.top);
  const side = Math.round(cut.width * EXTEND.side);
  const out = document.createElement("canvas");
  out.width = cut.width + 2 * side;
  out.height = cut.height + top;
  const context = out.getContext("2d");
  if (!context) return cut;
  const { width, height } = cut;
  context.drawImage(cut, side, top);
  context.drawImage(cut, 0, 0, width, 1, side, 0, width, top);
  context.drawImage(cut, 0, 0, 1, height, 0, top, side, height);
  context.drawImage(cut, width - 1, 0, 1, height, side + width, top, side, height);
  context.drawImage(cut, 0, 0, 1, 1, 0, 0, side, top);
  context.drawImage(cut, width - 1, 0, 1, 1, side + width, 0, side, top);
  return out;
}

/** How many print-shaped regions to search for a face when the whole upload shows none. */
const TRIES = 3;

/**
 * Finds the photo to use inside an upload: a printed photo lying on a table or scanner is cut out and
 * straightened, then the face is located in it.
 */
export async function autoCrop(upload: HTMLCanvasElement): Promise<AutoCropped> {
  const whole = await detectFace(upload);
  const raster = canvasToDetectionRaster(upload);
  const prints = pickPrints(detectItems(raster), raster, upload, whole.face);

  for (const quad of prints.slice(0, TRIES)) {
    const [tl, tr, , bl] = quad.map((p) => ({ x: p.x * upload.width, y: p.y * upload.height }));
    const warped = document.createElement("canvas");
    const width = Math.round(Math.hypot(tr.x - tl.x, tr.y - tl.y));
    const height = Math.round(Math.hypot(bl.x - tl.x, bl.y - tl.y));
    paintRaster(warped, warpQuad(canvasToRaster(upload), quad, width, height));
    const cut = extendBackdrop(withoutBorder(warped));
    const found = await detectFace(cut);
    if (found.face) return { source: cut, face: await withMeasuredCrown(cut, found.face), faceCount: found.faceCount };
  }

  return { source: upload, face: whole.face ? await withMeasuredCrown(upload, whole.face) : null, faceCount: whole.faceCount };
}
