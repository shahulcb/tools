import type { Raster } from "./quad";

const MAX_SOURCE_DIMENSION = 4000;
const DETECTION_DIMENSION = 1400;

function context(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is not available");
  return ctx;
}

/** Decodes an image file, applying its EXIF rotation. */
export async function imageFileToCanvas(file: File): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, MAX_SOURCE_DIMENSION / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = context(canvas);
  // Transparent images would otherwise export with black areas.
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas;
}

/** Decodes a data URL, such as a page handed over by a scan agent. */
export async function dataUrlToCanvas(dataUrl: string): Promise<HTMLCanvasElement> {
  const blob = await (await fetch(dataUrl)).blob();
  return imageFileToCanvas(new File([blob], "scan", { type: blob.type || "image/jpeg" }));
}

const rasterCache = new WeakMap<HTMLCanvasElement, Raster>();

/** Full-resolution pixels, cached because crops read the same page repeatedly. */
export function canvasToRaster(canvas: HTMLCanvasElement): Raster {
  const cached = rasterCache.get(canvas);
  if (cached) return cached;
  const { data, width, height } = context(canvas).getImageData(0, 0, canvas.width, canvas.height);
  const raster = { data, width, height };
  rasterCache.set(canvas, raster);
  return raster;
}

/** A small copy for card detection, which doesn't need print resolution. */
export function canvasToDetectionRaster(canvas: HTMLCanvasElement): Raster {
  const scale = Math.min(1, DETECTION_DIMENSION / Math.max(canvas.width, canvas.height));
  const small = document.createElement("canvas");
  small.width = Math.max(1, Math.round(canvas.width * scale));
  small.height = Math.max(1, Math.round(canvas.height * scale));
  const ctx = context(small);
  ctx.drawImage(canvas, 0, 0, small.width, small.height);
  const { data, width, height } = ctx.getImageData(0, 0, small.width, small.height);
  return { data, width, height };
}

export function paintRaster(canvas: HTMLCanvasElement, raster: Raster) {
  canvas.width = raster.width;
  canvas.height = raster.height;
  const pixels = new ImageData(new Uint8ClampedArray(raster.data), raster.width, raster.height);
  context(canvas).putImageData(pixels, 0, 0);
}

export function rasterToJpeg(raster: Raster, quality = 0.95): Promise<Blob> {
  const canvas = document.createElement("canvas");
  paintRaster(canvas, raster);
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Could not encode the image"))),
      "image/jpeg",
      quality,
    );
  });
}
