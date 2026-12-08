import { degrees, PDFDocument } from "pdf-lib";
import { fitToBudget } from "@/lib/image/size-target";
import { marginsForRotation, placeImage, POINTS_PER_MM, type Margins, type Orientation, type PageSizeOption } from "./geometry";

export interface ImageOptions {
  pageSize: PageSizeOption;
  orientation: Orientation;
  marginMm: number;
  /** JPEG quality from 0 to 1. PNG images stay lossless. */
  quality: number;
  /** Largest size for each image, in bytes. Quality, then resolution, is lowered to fit. Null means no limit. */
  maxImageBytes?: number | null;
}

export type MergeSource = { kind: "pdf"; bytes: Uint8Array } | { kind: "image"; canvas: HTMLCanvasElement; lossless: boolean };

function canvasBytes(canvas: HTMLCanvasElement, type: "image/jpeg" | "image/png", quality: number): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? blob.arrayBuffer().then((buffer) => resolve(new Uint8Array(buffer)), reject) : reject(new Error("Could not encode the image"))),
      type,
      quality,
    );
  });
}

/** Adds an image as a new page. */
function scaledCanvas(canvas: HTMLCanvasElement, scale: number): HTMLCanvasElement {
  if (scale >= 1) return canvas;
  const small = document.createElement("canvas");
  small.width = Math.max(1, Math.round(canvas.width * scale));
  small.height = Math.max(1, Math.round(canvas.height * scale));
  const context = small.getContext("2d");
  if (!context) throw new Error("Canvas is not available");
  context.imageSmoothingQuality = "high";
  context.drawImage(canvas, 0, 0, small.width, small.height);
  return small;
}

/** JPEG has no transparency, which would otherwise turn black, so see-through areas become white. */
function onWhite(canvas: HTMLCanvasElement): HTMLCanvasElement {
  const flat = document.createElement("canvas");
  flat.width = canvas.width;
  flat.height = canvas.height;
  const context = flat.getContext("2d");
  if (!context) throw new Error("Canvas is not available");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, flat.width, flat.height);
  context.drawImage(canvas, 0, 0);
  return flat;
}

async function imageBytes(canvas: HTMLCanvasElement, options: ImageOptions): Promise<Uint8Array> {
  const flat = onWhite(canvas);
  if (!options.maxImageBytes) return canvasBytes(flat, "image/jpeg", options.quality);
  const result = await fitToBudget((scale, quality) => canvasBytes(scaledCanvas(flat, scale), "image/jpeg", quality), options.maxImageBytes, options.quality);
  return result.bytes;
}

/** Adds an image as a new page. The page size follows the original picture, even when a size limit shrinks the stored image. */
export async function addImagePage(document: PDFDocument, canvas: HTMLCanvasElement, lossless: boolean, options: ImageOptions) {
  const image =
    lossless && !options.maxImageBytes
      ? await document.embedPng(await canvasBytes(canvas, "image/png", 1))
      : await document.embedJpg(await imageBytes(canvas, options));
  const placed = placeImage(canvas.width, canvas.height, options);
  const page = document.addPage([placed.pageWidth, placed.pageHeight]);
  page.drawImage(image, { x: placed.x, y: placed.y, width: placed.width, height: placed.height });
}

/** Joins PDFs and images, in order, into one PDF. */
export async function mergeSources(
  sources: MergeSource[],
  imageOptions: ImageOptions,
  onProgress?: (done: number) => void,
): Promise<Uint8Array> {
  const output = await PDFDocument.create();
  for (const [index, source] of sources.entries()) {
    if (source.kind === "pdf") {
      const input = await PDFDocument.load(source.bytes);
      const pages = await output.copyPages(input, input.getPageIndices());
      pages.forEach((page) => output.addPage(page));
    } else {
      await addImagePage(output, source.canvas, source.lossless, imageOptions);
    }
    onProgress?.(index + 1);
  }
  return output.save({ useObjectStreams: true });
}

/** Makes one PDF per group of 0-based page numbers. */
export async function splitPdf(bytes: Uint8Array, groups: number[][]): Promise<Uint8Array[]> {
  const input = await PDFDocument.load(bytes);
  const outputs: Uint8Array[] = [];
  for (const group of groups) {
    const output = await PDFDocument.create();
    (await output.copyPages(input, group)).forEach((page) => output.addPage(page));
    outputs.push(await output.save({ useObjectStreams: true }));
  }
  return outputs;
}

export interface PagePlan {
  /** 0-based page in the original. */
  source: number;
  /** Extra clockwise turn, in degrees. */
  rotation: number;
}

/** Rebuilds a PDF with pages reordered, turned or left out. */
export async function organizePdf(bytes: Uint8Array, plan: PagePlan[]): Promise<Uint8Array> {
  const input = await PDFDocument.load(bytes);
  const output = await PDFDocument.create();
  const pages = await output.copyPages(input, plan.map((item) => item.source));
  pages.forEach((page, index) => {
    const turn = plan[index].rotation;
    if (turn) page.setRotation(degrees((((page.getRotation().angle + turn) % 360) + 360) % 360));
    output.addPage(page);
  });
  return output.save({ useObjectStreams: true });
}

/**
 * Trims pages by margins in mm, measured on each page as displayed. Sets both the media box and
 * the crop box, so viewers and printers agree. Only the pages listed in `margins` are trimmed;
 * `keepOnlyCropped` drops the rest from the output entirely.
 */
export async function cropPdf(
  bytes: Uint8Array,
  margins: Record<number, Margins>,
  options: { keepOnlyCropped?: boolean } = {},
): Promise<Uint8Array> {
  const document = await PDFDocument.load(bytes);
  document.getPages().forEach((page, index) => {
    const displayed = margins[index];
    if (!displayed) return;
    const turned = marginsForRotation(displayed, page.getRotation().angle);
    const box = page.getCropBox();
    const left = turned.left * POINTS_PER_MM;
    const right = turned.right * POINTS_PER_MM;
    const top = turned.top * POINTS_PER_MM;
    const bottom = turned.bottom * POINTS_PER_MM;
    const width = box.width - left - right;
    const height = box.height - top - bottom;
    if (width <= 1 || height <= 1) throw new RangeError("Those margins leave nothing of the page.");
    page.setMediaBox(box.x + left, box.y + bottom, width, height);
    page.setCropBox(box.x + left, box.y + bottom, width, height);
  });

  if (!options.keepOnlyCropped) return document.save({ useObjectStreams: true });

  const keep = Object.keys(margins).map(Number).sort((a, b) => a - b);
  if (keep.length === 0) throw new RangeError("No page has a crop box, so there would be nothing to save.");
  const output = await PDFDocument.create();
  const copied = await output.copyPages(document, keep);
  copied.forEach((page) => output.addPage(page));
  return output.save({ useObjectStreams: true });
}

/** A one-page PDF of blank white paper, for inserting into a document being organized. */
export async function blankPagePdf(widthPt: number, heightPt: number): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  document.addPage([widthPt, heightPt]);
  return document.save({ useObjectStreams: true });
}
