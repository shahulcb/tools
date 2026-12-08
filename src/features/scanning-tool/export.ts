import { PDFDocument, rgb } from "pdf-lib";
import { POINTS_PER_MM } from "@/lib/pdf/geometry";
import { chooseGrid, fitInside, packShelves, type Paper } from "./layout";

const pt = (mm: number) => mm * POINTS_PER_MM;

export interface ScanImage {
  /** JPEG bytes. */
  bytes: Uint8Array;
  width: number;
  height: number;
}

export interface SheetOptions {
  paper: Paper;
  margin: number;
  spacing: number;
  /** Scans per page. Null puts them all on one page. */
  perPage: number | null;
  cutLines: boolean;
}

/** One page per scan, each fitted to the paper. */
export async function buildOnePerPage(scans: ScanImage[], paper: Paper, margin: number): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  for (const scan of scans) {
    const page = pdf.addPage([pt(paper.width), pt(paper.height)]);
    const image = await pdf.embedJpg(scan.bytes.slice());
    const box = fitInside(
      { x: margin, y: margin, width: paper.width - 2 * margin, height: paper.height - 2 * margin },
      scan.width / scan.height,
    );
    page.drawImage(image, { x: pt(box.x), y: pt(paper.height - box.y - box.height), width: pt(box.width), height: pt(box.height) });
  }
  return pdf.save({ useObjectStreams: true });
}

/** Several scans tiled on each page. */
export async function buildTiled(scans: ScanImage[], options: SheetOptions): Promise<Uint8Array> {
  const { paper, margin, spacing, perPage, cutLines } = options;
  const averageAspect = scans.reduce((sum, scan) => sum + scan.width / scan.height, 0) / Math.max(1, scans.length);
  const grid = chooseGrid({ paper, margin, spacing, perPage, count: scans.length, aspect: averageAspect });

  const pdf = await PDFDocument.create();
  for (let start = 0; start < scans.length; start += grid.perPage) {
    const slice = scans.slice(start, start + grid.perPage);
    const page = pdf.addPage([pt(paper.width), pt(paper.height)]);
    for (const [index, scan] of slice.entries()) {
      const cell = grid.cells[index];
      const box = fitInside(cell, scan.width / scan.height);
      const image = await pdf.embedJpg(scan.bytes.slice());
      page.drawImage(image, {
        x: pt(box.x),
        y: pt(paper.height - box.y - box.height),
        width: pt(box.width),
        height: pt(box.height),
      });
      if (cutLines) {
        page.drawRectangle({
          x: pt(cell.x),
          y: pt(paper.height - cell.y - cell.height),
          width: pt(cell.width),
          height: pt(cell.height),
          borderColor: rgb(0.75, 0.75, 0.75),
          borderWidth: 0.4,
          borderDashArray: [2, 2],
        });
      }
    }
  }
  return pdf.save({ useObjectStreams: true });
}

/** A scan with the size it really is, in millimetres. */
export interface SizedScan extends ScanImage {
  widthMm: number;
  heightMm: number;
}

/** Items at their real size, packed onto as many sheets as they need. */
export async function buildTrueSize(
  scans: SizedScan[],
  options: { paper: Paper; margin: number; spacing: number; cutLines: boolean },
): Promise<Uint8Array> {
  const { paper, margin, spacing, cutLines } = options;
  const { placements, pages } = packShelves(
    scans.map((scan) => ({ width: scan.widthMm, height: scan.heightMm })),
    paper,
    margin,
    spacing,
  );
  const pdf = await PDFDocument.create();
  const sheets = Array.from({ length: pages }, () => pdf.addPage([pt(paper.width), pt(paper.height)]));
  for (const [index, scan] of scans.entries()) {
    const place = placements[index];
    const sheet = sheets[place.page];
    const image = await pdf.embedJpg(scan.bytes.slice());
    sheet.drawImage(image, { x: pt(place.x), y: pt(paper.height - place.y - place.height), width: pt(place.width), height: pt(place.height) });
    if (cutLines) {
      sheet.drawRectangle({
        x: pt(place.x),
        y: pt(paper.height - place.y - place.height),
        width: pt(place.width),
        height: pt(place.height),
        borderColor: rgb(0.75, 0.75, 0.75),
        borderWidth: 0.4,
        borderDashArray: [2, 2],
      });
    }
  }
  return pdf.save({ useObjectStreams: true });
}
