import { buildOnePerPage } from "./export";
import type { PageFormat } from "./image-export";
import { pageFormat } from "./image-export";
import type { Paper } from "./layout";
import { fitToSize, type FitResult } from "./size-fit";

async function encode(canvas: HTMLCanvasElement, mime: string, quality: number): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, quality));
  // A browser that can't write a format hands back PNG instead, which would carry the wrong extension.
  if (!blob || blob.type !== mime) throw new Error(`This browser can't make ${mime} files.`);
  return new Uint8Array(await blob.arrayBuffer());
}

/**
 * One scan as a PDF or a picture that is no bigger than `maxBytes`, as good as that allows. The page size of a PDF stays
 * the same however small the picture inside it is made, so a scan still prints at its true size.
 */
export async function fitPage(
  canvas: HTMLCanvasElement,
  format: PageFormat,
  maxBytes: number,
  pdf: { paper: Paper; margin: number },
): Promise<FitResult> {
  const sizes = new Map<number, HTMLCanvasElement>();
  const at = (scale: number) => {
    const key = Math.round(scale * 1000) / 1000;
    let found = sizes.get(key);
    if (!found) {
      if (key >= 1) found = canvas;
      else {
        found = document.createElement("canvas");
        found.width = Math.max(1, Math.round(canvas.width * key));
        found.height = Math.max(1, Math.round(canvas.height * key));
        const context = found.getContext("2d")!;
        context.imageSmoothingQuality = "high";
        context.drawImage(canvas, 0, 0, found.width, found.height);
      }
      sizes.set(key, found);
    }
    return found;
  };

  const { mime } = pageFormat(format);
  const measure = async (scale: number, quality: number) => {
    const picture = at(scale);
    if (format === "pdf") {
      const jpeg = await encode(picture, "image/jpeg", quality);
      return buildOnePerPage([{ bytes: jpeg, width: picture.width, height: picture.height }], pdf.paper, pdf.margin);
    }
    return encode(picture, mime, format === "png" ? 1 : quality);
  };
  return fitToSize(measure, maxBytes, { lossy: format !== "png", longSide: Math.max(canvas.width, canvas.height) });
}
