export type ImageFormat = "jpeg" | "png" | "webp";
/** What one scanned page can be downloaded as. */
export type PageFormat = "pdf" | ImageFormat;

export const PAGE_FORMATS: { id: PageFormat; label: string; mime: string; extension: string }[] = [
  { id: "pdf", label: "PDF", mime: "application/pdf", extension: "pdf" },
  { id: "jpeg", label: "JPG", mime: "image/jpeg", extension: "jpg" },
  { id: "png", label: "PNG", mime: "image/png", extension: "png" },
  { id: "webp", label: "WebP", mime: "image/webp", extension: "webp" },
];

export function pageFormat(id: PageFormat) {
  return PAGE_FORMATS.find((format) => format.id === id) ?? PAGE_FORMATS[0];
}

/** The file a page downloads as, numbered by its place in the list: scan-1.pdf, scan-2.jpg. */
export function pageFileName(index: number, id: PageFormat): string {
  return `scan-${index + 1}.${pageFormat(id).extension}`;
}

/** Encodes one scanned page as a picture. JPG and WebP are lossy at high quality; PNG is exact. */
export async function encodeCanvas(canvas: HTMLCanvasElement, id: ImageFormat): Promise<Uint8Array> {
  const { mime, label } = pageFormat(id);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, 0.92));
  // A browser that can't write a format hands back PNG instead, which would carry the wrong extension.
  if (!blob || blob.type !== mime) throw new Error(`This browser can't save ${label} files.`);
  return new Uint8Array(await blob.arrayBuffer());
}
