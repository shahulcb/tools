import { canvasToRaster, paintRaster } from "@/lib/image/canvas";
import { detectItems } from "@/lib/image/detect-items";
import { warpQuad } from "@/lib/image/perspective";

/**
 * Cuts each separate item on a scan out into its own picture, straightened if it was put down crooked,
 * in reading order. Returns an empty list when the scan holds no clear item or is one item itself,
 * so the caller keeps the scan as it is.
 */
export function splitScan(scan: HTMLCanvasElement): HTMLCanvasElement[] {
  const raster = canvasToRaster(scan);
  return detectItems(raster).map((item) => {
    const canvas = document.createElement("canvas");
    paintRaster(canvas, warpQuad(raster, item.quad, Math.max(8, Math.round(item.width)), Math.max(8, Math.round(item.height))));
    return canvas;
  });
}
