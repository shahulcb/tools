import { degrees, PDFDocument } from "pdf-lib";
import { POINTS_PER_MM } from "@/lib/pdf/geometry";

export interface Stamp {
  page: number;
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  /** Clockwise on screen, in degrees. */
  rotation: number;
  /** PNG bytes. */
  image: Uint8Array;
}

const pt = (mm: number) => mm * POINTS_PER_MM;

/**
 * Draws each stamp onto its page and flattens the result.
 *
 * pdf-lib turns an image about its lower-left corner, while the editor turns it about its
 * centre, so the corner is worked back from where the centre has to land.
 */
export async function buildSignedPdf(pdfBytes: Uint8Array, stamps: Stamp[]): Promise<Uint8Array> {
  const document = await PDFDocument.load(pdfBytes);
  const pages = document.getPages();
  const embedded = new Map<Uint8Array, Awaited<ReturnType<typeof document.embedPng>>>();

  for (const stamp of stamps) {
    const page = pages[stamp.page];
    if (!page) continue;
    let image = embedded.get(stamp.image);
    if (!image) {
      image = await document.embedPng(stamp.image);
      embedded.set(stamp.image, image);
    }

    const width = pt(stamp.widthMm);
    const height = pt(stamp.heightMm);
    const { height: pageHeight } = page.getSize();
    // The editor measures from the top of the page; PDF measures from the bottom.
    const centreX = pt(stamp.xMm) + width / 2;
    const centreY = pageHeight - (pt(stamp.yMm) + height / 2);

    const radians = (-stamp.rotation * Math.PI) / 180;
    const cos = Math.cos(radians);
    const sin = Math.sin(radians);
    page.drawImage(image, {
      x: centreX - ((width / 2) * cos - (height / 2) * sin),
      y: centreY - ((width / 2) * sin + (height / 2) * cos),
      width,
      height,
      rotate: degrees(-stamp.rotation),
    });
  }

  return document.save({ useObjectStreams: true });
}
