import { setJpegDpi, setPngDpi } from "@/lib/image/dpi";
import type { PdfRenderer } from "./render";

export type ImageFormat = "jpeg" | "png";

/** Renders pages to image files at a chosen resolution, with the resolution recorded in each file. */
export async function pagesToImages(
  renderer: PdfRenderer,
  pages: number[],
  format: ImageFormat,
  dpi: number,
  onProgress?: (done: number) => void,
  /** When set, each page is saved as JPEG and its quality lowered until it fits. */
  maxBytes?: number | null,
): Promise<Uint8Array[]> {
  const files: Uint8Array[] = [];
  for (const [index, page] of pages.entries()) {
    const canvas = await renderer.render(page, { dpi });
    files.push(maxBytes ? await encodeUnder(canvas, maxBytes, dpi) : await encodeOnce(canvas, format, dpi));
    onProgress?.(index + 1);
  }
  return files;
}

async function toBytes(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
  if (!blob) throw new Error("Could not encode the page");
  return new Uint8Array(await blob.arrayBuffer());
}

async function encodeOnce(canvas: HTMLCanvasElement, format: ImageFormat, dpi: number): Promise<Uint8Array> {
  const bytes = await toBytes(canvas, format === "png" ? "image/png" : "image/jpeg", 0.92);
  return format === "png" ? setPngDpi(bytes, dpi) : setJpegDpi(bytes, dpi);
}

/** Lowers JPEG quality step by step, then scales the page down, until the file fits. */
async function encodeUnder(canvas: HTMLCanvasElement, maxBytes: number, dpi: number): Promise<Uint8Array> {
  let best = await toBytes(canvas, "image/jpeg", 0.92);
  if (best.length <= maxBytes) return setJpegDpi(best, dpi);
  for (const quality of [0.8, 0.65, 0.5, 0.38, 0.28, 0.2]) {
    best = await toBytes(canvas, "image/jpeg", quality);
    if (best.length <= maxBytes) return setJpegDpi(best, dpi);
  }
  const working = canvas;
  for (const scale of [0.75, 0.55, 0.4, 0.28]) {
    const smaller = document.createElement("canvas");
    smaller.width = Math.max(1, Math.round(canvas.width * scale));
    smaller.height = Math.max(1, Math.round(canvas.height * scale));
    smaller.getContext("2d")?.drawImage(working, 0, 0, smaller.width, smaller.height);
    const bytes = await toBytes(smaller, "image/jpeg", 0.6);
    if (bytes.length < best.length) best = bytes;
    if (bytes.length <= maxBytes) return setJpegDpi(bytes, Math.round(dpi * scale));
  }
  return setJpegDpi(best, dpi);
}
