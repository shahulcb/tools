import { paintRaster } from "@/lib/image/canvas";
import { signatureCutout } from "@/features/psc-photo/signature";

/** Analysing a phone photo at full size is slow and gains nothing: a signature stamp is only a few centimetres wide. */
const WORK_DIMENSION = 1800;

/**
 * Finds the ink in a picture of a signature, trims to it and makes the paper transparent, so the stamp is only
 * the signature. Returns null when no signature could be found, and the caller keeps the picture as it was.
 */
export function prepareSignature(picture: HTMLCanvasElement): HTMLCanvasElement | null {
  const scale = Math.min(1, WORK_DIMENSION / Math.max(picture.width, picture.height));
  const work = document.createElement("canvas");
  work.width = Math.max(1, Math.round(picture.width * scale));
  work.height = Math.max(1, Math.round(picture.height * scale));
  const context = work.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  context.drawImage(picture, 0, 0, work.width, work.height);
  const { data, width, height } = context.getImageData(0, 0, work.width, work.height);
  const cutout = signatureCutout({ data, width, height });
  if (!cutout) return null;
  const result = document.createElement("canvas");
  paintRaster(result, cutout);
  return result;
}
