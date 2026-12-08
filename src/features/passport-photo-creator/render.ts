import { applyAdjustments, type Adjustments } from "@/lib/image/adjust";
import type { Raster } from "@/lib/image/quad";
import { applyTone, type Tone } from "@/lib/image/tone";
import { toPhoto, toSource, type FaceGeometry, type Framing, type PhotoSize } from "./geometry";
import { applyShadows, hexToRgb, recolourDress } from "./look";

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A cut-out for part of the source. Everything outside `rect` counts as background. */
export interface SubjectMask {
  canvas: HTMLCanvasElement;
  rect: Rect;
}

/** How far beyond the visible photo the cut-out extends, so small moves don't reveal its edge. */
const MASK_MARGIN = 0.6;

/** The part of the source to cut out. A tight region gives the model more detail than the whole picture. */
export function maskRegion(framing: Framing, size: PhotoSize, imageWidth: number, imageHeight: number): Rect {
  const corners = [
    { x: 0, y: 0 },
    { x: size.widthMm, y: 0 },
    { x: size.widthMm, y: size.heightMm },
    { x: 0, y: size.heightMm },
  ].map((corner) => toSource(corner, framing, size));
  const xs = corners.map((corner) => corner.x);
  const ys = corners.map((corner) => corner.y);
  const marginX = (Math.max(...xs) - Math.min(...xs)) * MASK_MARGIN;
  const marginY = (Math.max(...ys) - Math.min(...ys)) * MASK_MARGIN;
  const left = Math.max(0, Math.floor(Math.min(...xs) - marginX));
  const top = Math.max(0, Math.floor(Math.min(...ys) - marginY));
  const right = Math.min(imageWidth, Math.ceil(Math.max(...xs) + marginX));
  const bottom = Math.min(imageHeight, Math.ceil(Math.max(...ys) + marginY));
  return { x: left, y: top, width: Math.max(1, right - left), height: Math.max(1, bottom - top) };
}

/** Sharpens a soft mask so backgrounds don't ghost through, turning values between low and high into 0–255. */
export function alphaToRgba(alpha: Float32Array, low: number, high: number): Uint8ClampedArray<ArrayBuffer> {
  const rgba = new Uint8ClampedArray(alpha.length * 4);
  for (let i = 0; i < alpha.length; i++) {
    rgba[i * 4 + 3] = ((alpha[i] - low) / (high - low)) * 255;
  }
  return rgba;
}

export function buildMask(result: { alpha: Float32Array; width: number; height: number }, rect: Rect, low: number, high: number): SubjectMask {
  const canvas = document.createElement("canvas");
  canvas.width = result.width;
  canvas.height = result.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas is not available");
  context.putImageData(new ImageData(alphaToRgba(result.alpha, low, high), result.width, result.height), 0, 0);
  return { canvas, rect };
}

export function cropCanvas(source: HTMLCanvasElement, rect: Rect): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = rect.width;
  canvas.height = rect.height;
  canvas.getContext("2d")?.drawImage(source, rect.x, rect.y, rect.width, rect.height, 0, 0, rect.width, rect.height);
  return canvas;
}

/** Shown as a checkerboard on screen, kept as real transparency in PNG, and printed as white. */
export const TRANSPARENT = "transparent";

export interface DressOptions {
  face: FaceGeometry;
  colour: string;
  tolerance: number;
}

export interface RenderOptions {
  source: HTMLCanvasElement;
  framing: Framing;
  size: PhotoSize;
  pixels: { width: number; height: number };
  mask: SubjectMask | null;
  background: string;
  adjustments: Adjustments;
  tone: Tone;
  shadows?: number;
  dress?: DressOptions | null;
}

/** Where to look for the clothes: either shoulder, below the chin, in output pixels. */
export function dressRegion(face: FaceGeometry, framing: Framing, size: PhotoSize, pixels: { width: number; height: number }) {
  const pxPerMm = pixels.width / size.widthMm;
  const px = (point: { x: number; y: number }) => {
    const mm = toPhoto(point, framing, size);
    return { x: mm.x * pxPerMm, y: mm.y * pxPerMm };
  };
  const chin = px(face.chin);
  const forehead = px(face.foreheadTop);
  const eyeGap = Math.hypot(...(["x", "y"] as const).map((axis) => px(face.rightEye)[axis] - px(face.leftEye)[axis]));
  const faceHeight = Math.hypot(chin.x - forehead.x, chin.y - forehead.y);
  const startY = chin.y + faceHeight * 0.15;
  const seedY = Math.min(pixels.height - 3, chin.y + (pixels.height - chin.y) * 0.75);
  const reach = Math.max(eyeGap * 1.5, faceHeight * 0.55);
  return {
    startY,
    seeds: seedY > startY ? [{ x: chin.x - reach, y: seedY }, { x: chin.x + reach, y: seedY }] : [],
  };
}

/** Produces the finished photo. Tone edits apply to the person only, so the background stays its exact colour. */
export function renderPhoto({ source, framing, size, pixels, mask, background, adjustments, tone, shadows = 0, dress = null }: RenderOptions): HTMLCanvasElement {
  const layer = document.createElement("canvas");
  layer.width = pixels.width;
  layer.height = pixels.height;
  const context = layer.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Canvas is not available");
  context.imageSmoothingQuality = "high";

  const place = () => {
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.translate(pixels.width / 2, pixels.height / 2);
    context.rotate(framing.rotation);
    const pxPerSource = framing.scale * (pixels.width / size.widthMm);
    context.scale(pxPerSource, pxPerSource);
    context.translate(-framing.cx, -framing.cy);
  };
  place();
  context.drawImage(source, 0, 0);

  // The cut-out goes on first, so the dress search can't wander into the removed background.
  if (mask) {
    context.globalCompositeOperation = "destination-in";
    context.drawImage(mask.canvas, mask.rect.x, mask.rect.y, mask.rect.width, mask.rect.height);
    context.globalCompositeOperation = "source-over";
  }
  context.setTransform(1, 0, 0, 1, 0, 0);

  let edited = context.getImageData(0, 0, pixels.width, pixels.height) as Raster;
  if (shadows !== 0) edited = applyShadows(edited, shadows);
  edited = applyTone(applyAdjustments(edited, adjustments), tone);
  if (dress) {
    const region = dressRegion(dress.face, framing, size, pixels);
    edited = recolourDress(edited, { ...region, colour: hexToRgb(dress.colour), tolerance: dress.tolerance });
  }
  context.putImageData(new ImageData(new Uint8ClampedArray(edited.data), pixels.width, pixels.height), 0, 0);

  if (background === TRANSPARENT) return layer;
  const output = document.createElement("canvas");
  output.width = pixels.width;
  output.height = pixels.height;
  const outputContext = output.getContext("2d");
  if (!outputContext) throw new Error("Canvas is not available");
  outputContext.fillStyle = background;
  outputContext.fillRect(0, 0, pixels.width, pixels.height);
  outputContext.drawImage(layer, 0, 0);
  return output;
}

/** JPEG has no transparency, so anything see-through is put on white first. */
export function canvasToJpeg(canvas: HTMLCanvasElement, quality = 0.95): Promise<Blob> {
  const flat = document.createElement("canvas");
  flat.width = canvas.width;
  flat.height = canvas.height;
  const context = flat.getContext("2d");
  if (!context) return Promise.reject(new Error("Canvas is not available"));
  context.fillStyle = "#fff";
  context.fillRect(0, 0, flat.width, flat.height);
  context.drawImage(canvas, 0, 0);
  return new Promise((resolve, reject) => {
    flat.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Could not encode the image"))), "image/jpeg", quality);
  });
}

export function canvasToPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Could not encode the image"))), "image/png");
  });
}
