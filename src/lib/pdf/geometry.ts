export const POINTS_PER_MM = 72 / 25.4;

export type PageSizeOption = "a4" | "a5" | "a3" | "letter" | "legal" | "image";
export type Orientation = "auto" | "portrait" | "landscape";

const SIZES = {
  a4: { width: 595.28, height: 841.89 },
  a5: { width: 419.53, height: 595.28 },
  a3: { width: 841.89, height: 1190.55 },
  letter: { width: 612, height: 792 },
  legal: { width: 612, height: 1008 },
};
/** PDF's largest allowed page side, in points. */
const MAX_SIDE = 14400;

export interface ImagePlacement {
  pageWidth: number;
  pageHeight: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Where an image goes on its page, in points. Fixed paper sizes fit the image inside the margins
 * without stretching it. "image" makes the page the size of the picture, at 72 pixels per inch.
 */
export function placeImage(
  imageWidth: number,
  imageHeight: number,
  options: { pageSize: PageSizeOption; orientation: Orientation; marginMm: number },
): ImagePlacement {
  if (options.pageSize === "image") {
    const scale = Math.min(1, MAX_SIDE / Math.max(imageWidth, imageHeight));
    const width = imageWidth * scale;
    const height = imageHeight * scale;
    return { pageWidth: width, pageHeight: height, x: 0, y: 0, width, height };
  }
  const paper = SIZES[options.pageSize];
  const landscape =
    options.orientation === "landscape" || (options.orientation === "auto" && imageWidth > imageHeight);
  const pageWidth = landscape ? paper.height : paper.width;
  const pageHeight = landscape ? paper.width : paper.height;
  const margin = options.marginMm * POINTS_PER_MM;
  const scale = Math.min((pageWidth - 2 * margin) / imageWidth, (pageHeight - 2 * margin) / imageHeight);
  const width = imageWidth * scale;
  const height = imageHeight * scale;
  return { pageWidth, pageHeight, x: (pageWidth - width) / 2, y: (pageHeight - height) / 2, width, height };
}

export interface Margins {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/**
 * Crop margins are chosen on the page as it's displayed, but PDF boxes are in the page's own
 * coordinates, before its rotation. This maps one to the other.
 */
export function marginsForRotation(displayed: Margins, rotation: number): Margins {
  const { top, right, bottom, left } = displayed;
  switch (((rotation % 360) + 360) % 360) {
    case 90:
      return { top: right, right: bottom, bottom: left, left: top };
    case 180:
      return { top: bottom, right: left, bottom: top, left: right };
    case 270:
      return { top: left, right: top, bottom: right, left: bottom };
    default:
      return displayed;
  }
}
