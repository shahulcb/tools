/** A crop as fractions (0 to 1) of the turned picture. */
export interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type QuarterTurn = 0 | 90 | 180 | 270;

export interface PageEdit {
  /** Clockwise. */
  rotation: QuarterTurn;
  crop: CropRect | null;
}

export const NO_EDIT: PageEdit = { rotation: 0, crop: null };
export const FULL_CROP: CropRect = { x: 0, y: 0, width: 1, height: 1 };
/** Smallest crop side, as a fraction, so the box can't collapse. */
export const MIN_CROP = 0.05;

export function turn(rotation: QuarterTurn, clockwise: boolean): QuarterTurn {
  return ((((rotation + (clockwise ? 90 : -90)) % 360) + 360) % 360) as QuarterTurn;
}

/** Where the same part of the picture lands after a quarter turn. */
export function turnCrop(rect: CropRect, clockwise: boolean): CropRect {
  return clockwise
    ? { x: 1 - (rect.y + rect.height), y: rect.x, width: rect.height, height: rect.width }
    : { x: rect.y, y: 1 - (rect.x + rect.width), width: rect.height, height: rect.width };
}

/** Keeps the crop inside the picture and at least the minimum size. */
export function clampCrop(rect: CropRect): CropRect {
  const width = Math.min(1, Math.max(MIN_CROP, rect.width));
  const height = Math.min(1, Math.max(MIN_CROP, rect.height));
  return { x: Math.min(1 - width, Math.max(0, rect.x)), y: Math.min(1 - height, Math.max(0, rect.y)), width, height };
}

export type CropHandle = "move" | "nw" | "ne" | "se" | "sw";

/** Moves one corner (or the whole box) by a distance in fractions, keeping the opposite corner fixed. */
export function dragCrop(rect: CropRect, handle: CropHandle, dx: number, dy: number): CropRect {
  if (handle === "move") return clampCrop({ ...rect, x: rect.x + dx, y: rect.y + dy });
  let left = rect.x;
  let top = rect.y;
  let right = rect.x + rect.width;
  let bottom = rect.y + rect.height;
  if (handle === "nw" || handle === "sw") left = Math.min(right - MIN_CROP, Math.max(0, left + dx));
  if (handle === "ne" || handle === "se") right = Math.max(left + MIN_CROP, Math.min(1, right + dx));
  if (handle === "nw" || handle === "ne") top = Math.min(bottom - MIN_CROP, Math.max(0, top + dy));
  if (handle === "sw" || handle === "se") bottom = Math.max(top + MIN_CROP, Math.min(1, bottom + dy));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

export function isFullCrop(rect: CropRect | null) {
  return !rect || (rect.x <= 0.001 && rect.y <= 0.001 && rect.width >= 0.999 && rect.height >= 0.999);
}

/** Turns, then crops, the original picture. */
export function renderEdit(original: HTMLCanvasElement, { rotation, crop }: PageEdit): HTMLCanvasElement {
  const sideways = rotation === 90 || rotation === 270;
  const turnedWidth = sideways ? original.height : original.width;
  const turnedHeight = sideways ? original.width : original.height;
  const area = crop ?? FULL_CROP;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(area.width * turnedWidth));
  canvas.height = Math.max(1, Math.round(area.height * turnedHeight));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas is not available");
  context.imageSmoothingQuality = "high";
  context.translate(-area.x * turnedWidth, -area.y * turnedHeight);
  context.translate(turnedWidth / 2, turnedHeight / 2);
  context.rotate((rotation * Math.PI) / 180);
  context.drawImage(original, -original.width / 2, -original.height / 2);
  return canvas;
}

/** "My scan 01" becomes "My scan 01.pdf", and characters that file systems reject are removed. */
export function pdfFileName(name: string): string {
  const cleaned = name.replace(/\.pdf$/i, "").replace(/[\\/:*?"<>|\u0000-\u001f]/g, "").trim();
  return `${cleaned || "images-to-pdf"}.pdf`;
}
