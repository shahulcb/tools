import { PDFDocument, rgb } from "pdf-lib";
import { MARK_STYLE, markSegments, type Paper, type Sheet, type SheetMarks, type SheetOptions } from "./layout";

const POINTS_PER_MM = 72 / 25.4;
const pt = (mm: number) => mm * POINTS_PER_MM;

/** Builds a print-ready PDF with every photo at its exact physical size. */
export async function buildPhotoSheetPdf(
  jpeg: Uint8Array,
  sheet: Sheet,
  options: Pick<SheetOptions, "paper" | "photoWidth" | "photoHeight">,
  marks: SheetMarks,
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const image = await pdf.embedJpg(jpeg);
  const { paper, photoWidth, photoHeight } = options;
  const flip = (y: number) => pt(paper.height - y);

  for (const positions of sheet.pages) {
    const page = pdf.addPage([pt(paper.width), pt(paper.height)]);
    for (const position of positions) {
      page.drawImage(image, {
        x: pt(position.x),
        y: flip(position.y + photoHeight),
        width: pt(photoWidth),
        height: pt(photoHeight),
      });
      // Drawn after the photo so the outline sits on top of its edge.
      for (const line of markSegments(position, sheet, { width: photoWidth, height: photoHeight }, marks)) {
        const style = MARK_STYLE[line.kind];
        page.drawLine({
          start: { x: pt(line.x1), y: flip(line.y1) },
          end: { x: pt(line.x2), y: flip(line.y2) },
          thickness: pt(style.width),
          color: rgb(style.colour[0], style.colour[1], style.colour[2]),
          dashArray: line.dashed ? MARK_STYLE.dash.map(pt) : undefined,
        });
      }
    }
  }
  return pdf.save();
}

/** Draws one sheet page to a 300 DPI canvas, for image export. */
export function renderSheetPage(
  photo: HTMLCanvasElement,
  positions: Sheet["pages"][number],
  sheet: Sheet,
  options: { paper: Paper; photoWidth: number; photoHeight: number },
  marks: SheetMarks,
): HTMLCanvasElement {
  const pxPerMm = 300 / 25.4;
  const px = (mm: number) => mm * pxPerMm;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(px(options.paper.width));
  canvas.height = Math.round(px(options.paper.height));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas is not available");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = "high";
  for (const position of positions) {
    context.drawImage(photo, px(position.x), px(position.y), px(options.photoWidth), px(options.photoHeight));
    for (const line of markSegments(position, sheet, { width: options.photoWidth, height: options.photoHeight }, marks)) {
      const style = MARK_STYLE[line.kind];
      context.strokeStyle = `rgb(${style.colour.map((value) => Math.round(value * 255)).join(",")})`;
      context.lineWidth = Math.max(1, px(style.width));
      context.setLineDash(line.dashed ? MARK_STYLE.dash.map(px) : []);
      context.beginPath();
      context.moveTo(px(line.x1), px(line.y1));
      context.lineTo(px(line.x2), px(line.y2));
      context.stroke();
    }
  }
  return canvas;
}
