export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Opens the browser print dialog for a PDF, using a hidden frame so the page stays where it is. */
export function printPdf(blob: Blob) {
  const url = URL.createObjectURL(blob);
  const frame = document.createElement("iframe");
  frame.style.cssText = "position:fixed;width:0;height:0;border:0;visibility:hidden";
  frame.src = url;
  frame.onload = () => {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
  };
  document.body.appendChild(frame);
  // The frame must outlive the print dialog, which blocks for an unknown time.
  setTimeout(() => {
    frame.remove();
    URL.revokeObjectURL(url);
  }, 10 * 60_000);
}

export interface PrintImage {
  blob: Blob;
  /** Where the image sits on the page, in millimetres from the top-left. */
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Prints a run of pages at an exact paper size, each holding any number of placed images.
 *
 * A PDF in a print frame is laid out on whatever paper the printer defaults to, usually A4, so a
 * card-sized page comes out centred on a sheet. Printing HTML instead lets `@page size` ask for the
 * paper itself, which is the only way a browser can choose it.
 */
export async function printPagesAtSize(pages: PrintImage[][], page: { width: number; height: number }) {
  const urls = new Map<PrintImage, string>();
  for (const image of pages.flat()) urls.set(image, URL.createObjectURL(image.blob));
  const mm = (value: number) => `${value}mm`;
  const body = pages
    .map(
      (images) =>
        `<div class="page">` +
        images
          .map(
            (image) =>
              `<img src="${urls.get(image)}" style="left:${mm(image.x)};top:${mm(image.y)};width:${mm(image.width)};height:${mm(image.height)}">`,
          )
          .join("") +
        `</div>`,
    )
    .join("");

  const frame = document.createElement("iframe");
  frame.style.cssText = "position:fixed;width:0;height:0;border:0;visibility:hidden";
  document.body.appendChild(frame);
  const document_ = frame.contentDocument;
  if (!document_) {
    urls.forEach((url) => URL.revokeObjectURL(url));
    frame.remove();
    throw new Error("Could not open a print frame");
  }

  document_.open();
  document_.write(
    `<!doctype html><html><head><meta charset="utf-8"><style>` +
      `@page{size:${mm(page.width)} ${mm(page.height)};margin:0}` +
      `html,body{margin:0;padding:0;background:#fff}` +
      `.page{position:relative;overflow:hidden;width:${mm(page.width)};height:${mm(page.height)};break-after:page}` +
      `.page:last-child{break-after:auto}` +
      `img{position:absolute}` +
      `</style></head><body>${body}</body></html>`,
  );
  document_.close();

  // Printing before the images decode would hand the printer blank pages.
  await Promise.all(
    Array.from(document_.images).map((image) =>
      image.complete ? Promise.resolve() : new Promise((resolve) => {
        image.onload = resolve;
        image.onerror = resolve;
      }),
    ),
  );

  frame.contentWindow?.focus();
  frame.contentWindow?.print();
  // The frame must outlive the print dialog, which blocks for an unknown time.
  setTimeout(() => {
    frame.remove();
    urls.forEach((url) => URL.revokeObjectURL(url));
  }, 10 * 60_000);
}
