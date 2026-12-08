import { PDFDocument, rgb, type PDFImage } from "pdf-lib";
import { CARD_H, CARD_W, cutMarks, paginate, type Layout, type Position } from "./layout";

const POINTS_PER_MM = 72 / 25.4;

export interface SheetBytes {
  front: Uint8Array;
  back: Uint8Array | null;
}

/** Builds a print-ready PDF at true physical size. Images are 300 DPI JPEGs placed at exact card dimensions. */
export async function buildSheetPdf(
  items: SheetBytes[],
  layout: Layout,
  options: { cutMarks: boolean },
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const pt = (mm: number) => mm * POINTS_PER_MM;

  for (const items_ of paginate(items, layout.capacity)) {
    const page = pdf.addPage([pt(layout.pageWidth), pt(layout.pageHeight)]);
    const flipY = (y: number) => pt(layout.pageHeight - y);

    if (options.cutMarks) {
      items_.forEach((item, index) => {
        const slot = layout.slots[index];
        const positions = item.back ? [slot.front, slot.back] : [slot.front];
        for (const line of positions.flatMap(cutMarks)) {
          page.drawLine({
            start: { x: pt(line.x1), y: flipY(line.y1) },
            end: { x: pt(line.x2), y: flipY(line.y2) },
            thickness: 0.35,
            color: rgb(0, 0, 0),
          });
        }
      });
    }

    const place = (image: PDFImage, { x, y }: Position) =>
      page.drawImage(image, {
        x: pt(x),
        y: flipY(y + CARD_H),
        width: pt(CARD_W),
        height: pt(CARD_H),
      });

    for (let index = 0; index < items_.length; index++) {
      const item = items_[index];
      const slot = layout.slots[index];
      place(await pdf.embedJpg(item.front), slot.front);
      if (item.back) place(await pdf.embedJpg(item.back), slot.back);
    }
  }
  return pdf.save();
}
