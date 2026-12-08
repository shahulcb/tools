import { PDFDocument, rgb, StandardFonts } from "pdf-lib";

/**
 * Builds a made-up page laid out like a UIDAI e-Aadhaar letter, measured from a real one.
 * It holds no real details. Card areas are solid colours so tests can check exactly what was cropped.
 */
export async function buildAadhaarLikePdf(): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([612, 792]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const fromTop = (y: number) => 792 - y;
  const black = rgb(0, 0, 0);
  const line = (x1: number, y1: number, x2: number, y2: number, dashArray?: number[]) =>
    page.drawLine({ start: { x: x1, y: fromTop(y1) }, end: { x: x2, y: fromTop(y2) }, thickness: 1, color: black, dashArray });

  page.drawRectangle({ x: 48.5, y: fromTop(572.8 + 160.6), width: 252.6, height: 160.6, color: rgb(20 / 255, 40 / 255, 120 / 255) });
  page.drawRectangle({ x: 310.9, y: fromTop(572.8 + 160.6), width: 252.6, height: 160.6, color: rgb(130 / 255, 20 / 255, 40 / 255) });

  line(48, 108, 48, 734);
  line(564, 108, 564, 734);
  line(48, 108, 564, 108);
  line(48, 734, 564, 734);
  line(301.6, 108, 301.6, 734);
  line(310.4, 108, 310.4, 734);
  line(48, 569, 301.6, 569);
  line(310.4, 556, 564, 556);
  line(48, 572.2, 301.6, 572.2, [4, 2.5]);
  line(310.4, 572.2, 564, 572.2, [4, 2.5]);

  page.drawText("Government of India", { x: 70, y: fromTop(160), size: 14, font });
  page.drawText("Unique Identification Authority of India", { x: 70, y: fromTop(190), size: 12, font });
  page.drawText("SAMPLE - NOT A REAL DOCUMENT", { x: 70, y: fromTop(300), size: 12, font });
  for (let y = 520; y < 565; y += 11) {
    page.drawText("Sample text line near the cut line, 0000 0000 0000", { x: 56, y: fromTop(y), size: 8, font });
    page.drawText("Sample information text 0000 0000", { x: 318, y: fromTop(y - 20), size: 8, font });
  }
  return Buffer.from(await pdf.save());
}
