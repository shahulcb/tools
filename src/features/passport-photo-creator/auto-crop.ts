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
    const cut = document.createElement("canvas");
    const width = Math.round(Math.hypot(tr.x - tl.x, tr.y - tl.y));
    const height = Math.round(Math.hypot(bl.x - tl.x, bl.y - tl.y));
    paintRaster(cut, warpQuad(canvasToRaster(upload), quad, width, height));
    const found = await detectFace(cut);
    if (found.face) return { source: cut, face: await withMeasuredCrown(cut, found.face), faceCount: found.faceCount };
  }

  return { source: upload, face: whole.face ? await withMeasuredCrown(upload, whole.face) : null, faceCount: whole.faceCount };
}
