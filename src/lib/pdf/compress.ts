import { decodePDFRawStream, PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFRef } from "pdf-lib";
import { optimisePdf } from "./qpdf";
import { PdfRenderer } from "./render";

export interface CompressionLevel {
  id: string;
  label: string;
  description: string;
  /** Highest resolution kept for images, in pixels per inch of the largest page. */
  dpi: number;
  quality: number;
  /** Turns every page into a picture. Smallest, but text can no longer be selected. */
  rasterise: boolean;
}

export const COMPRESSION_LEVELS: CompressionLevel[] = [
  { id: "light", label: "Light", description: "Best quality, smaller savings", dpi: 200, quality: 0.85, rasterise: false },
  { id: "recommended", label: "Recommended", description: "Good quality, good savings", dpi: 150, quality: 0.72, rasterise: false },
  { id: "strong", label: "Strong", description: "Smaller file, lower image quality", dpi: 110, quality: 0.6, rasterise: false },
  { id: "maximum", label: "Maximum", description: "Pages become pictures. Text can't be selected afterwards.", dpi: 100, quality: 0.55, rasterise: true },
];

function name(dict: PDFDict, key: string): string | undefined {
  const value = dict.lookup(PDFName.of(key));
  return value instanceof PDFName ? value.decodeText() : undefined;
}

function number(dict: PDFDict, key: string): number | undefined {
  const value = dict.lookup(PDFName.of(key));
  return value instanceof PDFNumber ? value.asNumber() : undefined;
}

/** Colour channels for the colour spaces this can safely re-encode, or null to leave the image alone. */
function channels(dict: PDFDict): 1 | 3 | null {
  const space = dict.lookup(PDFName.of("ColorSpace"));
  if (space instanceof PDFName) {
    if (space.decodeText() === "DeviceRGB") return 3;
    if (space.decodeText() === "DeviceGray") return 1;
    return null;
  }
  if (space instanceof PDFArray && space.size() === 2) {
    const kind = space.lookup(0);
    const profile = space.lookup(1);
    if (kind instanceof PDFName && kind.decodeText() === "ICCBased" && profile instanceof PDFRawStream) {
      const n = number(profile.dict, "N");
      return n === 3 ? 3 : n === 1 ? 1 : null;
    }
  }
  return null;
}

async function decodeImage(stream: PDFRawStream, width: number, height: number): Promise<CanvasImageSource | null> {
  const filter = stream.dict.lookup(PDFName.of("Filter"));
  const filterName = filter instanceof PDFName ? filter.decodeText() : filter instanceof PDFArray && filter.size() === 1 ? (filter.lookup(0) as PDFName).decodeText() : null;
  const count = channels(stream.dict);
  if (!count) return null;

  if (filterName === "DCTDecode") {
    return createImageBitmap(new Blob([stream.contents.slice()], { type: "image/jpeg" }));
  }
  if (filterName === "FlateDecode" && number(stream.dict, "BitsPerComponent") === 8) {
    const raw = decodePDFRawStream(stream).decode();
    if (raw.length < width * height * count) return null;
    const rgba = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height; i++) {
      if (count === 3) rgba.set([raw[i * 3], raw[i * 3 + 1], raw[i * 3 + 2], 255], i * 4);
      else rgba.set([raw[i], raw[i], raw[i], 255], i * 4);
    }
    return createImageBitmap(new ImageData(rgba, width, height));
  }
  return null;
}

/**
 * Re-encodes photos inside the PDF at a lower resolution and quality. Text, vector drawings and any
 * image that can't be safely re-encoded (transparency, masks, unusual colour) are left exactly as they were.
 */
async function recompressImages(bytes: Uint8Array, level: CompressionLevel): Promise<Uint8Array> {
  const document = await PDFDocument.load(bytes);
  const largestSide = Math.max(...document.getPages().map((page) => Math.max(page.getWidth(), page.getHeight()))) / 72;
  const maxPixels = largestSide * level.dpi;

  for (const [ref, object] of document.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFRawStream) || name(object.dict, "Subtype") !== "Image") continue;
    const dict = object.dict;
    if (dict.has(PDFName.of("SMask")) || dict.has(PDFName.of("Mask")) || dict.has(PDFName.of("Decode")) || dict.lookup(PDFName.of("ImageMask"))) continue;
    const width = number(dict, "Width");
    const height = number(dict, "Height");
    if (!width || !height || width * height < 10_000) continue;

    let source: CanvasImageSource | null = null;
    try {
      source = await decodeImage(object, width, height);
    } catch {
      source = null;
    }
    if (!source) continue;

    const scale = Math.min(1, maxPixels / Math.max(width, height));
    const canvas = window.document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext("2d");
    if (!context) continue;
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
    if ("close" in source) (source as ImageBitmap).close();
    const jpeg = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", level.quality));
    if (!jpeg) continue;
    const encoded = new Uint8Array(await jpeg.arrayBuffer());
    if (encoded.length >= object.contents.length * 0.9) continue;

    const replacement = document.context.obj({
      Type: "XObject",
      Subtype: "Image",
      Width: canvas.width,
      Height: canvas.height,
      ColorSpace: "DeviceRGB",
      BitsPerComponent: 8,
      Filter: "DCTDecode",
    });
    document.context.assign(ref as PDFRef, PDFRawStream.of(replacement, encoded));
  }
  return document.save({ useObjectStreams: true });
}

/** Redraws every page as a JPEG picture, keeping the page sizes. */
async function rasterise(bytes: Uint8Array, level: CompressionLevel, onProgress?: (fraction: number) => void): Promise<Uint8Array> {
  const renderer = await PdfRenderer.open(bytes);
  try {
    const output = await PDFDocument.create();
    for (let index = 0; index < renderer.pageCount; index++) {
      const size = await renderer.pageSize(index);
      const canvas = await renderer.render(index, { dpi: level.dpi });
      const jpeg = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", level.quality));
      if (!jpeg) throw new Error("Could not encode the page");
      const image = await output.embedJpg(new Uint8Array(await jpeg.arrayBuffer()));
      output.addPage([size.width, size.height]).drawImage(image, { x: 0, y: 0, width: size.width, height: size.height });
      onProgress?.((index + 1) / renderer.pageCount);
    }
    return output.save({ useObjectStreams: true });
  } finally {
    await renderer.destroy();
  }
}

/** Compresses at one level. Never returns something larger than the input. */
export async function compressPdf(bytes: Uint8Array, level: CompressionLevel, onProgress?: (fraction: number) => void): Promise<Uint8Array> {
  const processed = level.rasterise ? await rasterise(bytes, level, onProgress) : await recompressImages(bytes, level);
  const optimised = await optimisePdf(processed);
  return optimised.length < bytes.length ? optimised : bytes;
}

/** Tries stronger settings in turn until the file fits under `maxBytes`. */
const RASTER_STEPS: CompressionLevel[] = [
  { id: "raster-150", label: "", description: "", dpi: 150, quality: 0.7, rasterise: true },
  { id: "raster-120", label: "", description: "", dpi: 120, quality: 0.6, rasterise: true },
  { id: "raster-96", label: "", description: "", dpi: 96, quality: 0.5, rasterise: true },
  { id: "raster-72", label: "", description: "", dpi: 72, quality: 0.4, rasterise: true },
];

/** Squeezes the images harder while leaving the page's real text alone. */
const TEXT_SAFE_STEPS: CompressionLevel[] = [
  ...COMPRESSION_LEVELS.slice(0, 3),
  { id: "text-96", label: "", description: "", dpi: 96, quality: 0.5, rasterise: false },
  { id: "text-72", label: "", description: "", dpi: 72, quality: 0.4, rasterise: false },
  { id: "text-60", label: "", description: "", dpi: 60, quality: 0.3, rasterise: false },
];

export interface LimitResult {
  bytes: Uint8Array;
  fits: boolean;
  /** True when pages had to become pictures to fit. */
  rasterised: boolean;
}

export interface LimitOptions {
  /**
   * Keeps the page's selectable text, squeezing the images much harder first and only turning
   * pages into pictures when nothing else gets under the limit.
   */
  preserveText?: boolean;
}

export async function compressToLimit(
  bytes: Uint8Array,
  maxBytes: number,
  options: LimitOptions = {},
  onStep?: (step: number, total: number) => void,
): Promise<LimitResult> {
  if (bytes.length <= maxBytes) return { bytes, fits: true, rasterised: false };
  const lossless = await optimisePdf(bytes);
  if (lossless.length <= maxBytes) return { bytes: lossless, fits: true, rasterised: false };

  const steps = options.preserveText
    ? [...TEXT_SAFE_STEPS, ...RASTER_STEPS]
    : [...COMPRESSION_LEVELS.slice(0, 3), ...RASTER_STEPS];

  let smallest = { bytes: lossless, rasterised: false };
  for (const [index, level] of steps.entries()) {
    onStep?.(index + 1, steps.length);
    const result = await compressPdf(bytes, level);
    if (result.length < smallest.bytes.length) smallest = { bytes: result, rasterised: level.rasterise };
    if (result.length <= maxBytes) return { bytes: result, fits: true, rasterised: level.rasterise };
  }
  return { ...smallest, fits: false };
}

/**
 * A compression level from a 0–100 strength, for a slider. Higher is smaller and rougher.
 * Text stays selectable throughout when `preserveText` is set.
 */
export function levelFromStrength(strength: number, preserveText: boolean): CompressionLevel {
  const amount = Math.min(100, Math.max(0, strength)) / 100;
  return {
    id: `strength-${Math.round(amount * 100)}`,
    label: "",
    description: "",
    dpi: Math.round((preserveText ? 220 : 200) - amount * (preserveText ? 100 : 120)),
    quality: Math.round((0.92 - amount * 0.55) * 100) / 100,
    // Only the very strongest setting flattens pages, and never when text is being preserved.
    rasterise: !preserveText && amount > 0.85,
  };
}
