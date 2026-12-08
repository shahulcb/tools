import type { CSSProperties } from "react";
import { A4_H, A4_W, CARD_H, CARD_W, PAGE_MARGIN } from "@/features/id-lamination/layout";

export type Printer = "card" | "canon" | "epson" | "dragonP" | "dragonL";
export type Alignment = "center" | "left" | "right";

/** A card-sized page, for printers that take one card at a time. */
const CARD_PAGE = { width: CARD_W, height: CARD_H };
const A4_PORTRAIT = { width: A4_W, height: A4_H };
const A4_LANDSCAPE = { width: A4_H, height: A4_W };

export const PRINTERS: { id: Printer; name: string; page: { width: number; height: number } }[] = [
  { id: "card", name: "Card Printer", page: CARD_PAGE },
  { id: "canon", name: "Canon G6000 Series", page: A4_PORTRAIT },
  { id: "epson", name: "Epson Tray", page: CARD_PAGE },
  { id: "dragonP", name: "Dragon Sheet (Portrait)", page: A4_PORTRAIT },
  { id: "dragonL", name: "Dragon Sheet (Landscape)", page: A4_LANDSCAPE },
];

export const ALIGNMENTS: { id: Alignment; name: string }[] = [
  { id: "center", name: "Center" },
  { id: "left", name: "Left" },
  { id: "right", name: "Right" },
];

function pageOf(printer: Printer) {
  return (PRINTERS.find((option) => option.id === printer) ?? PRINTERS[0]).page;
}

/** True when the printer takes a single card, so there is nowhere on the page to align it. */
export function printsOneCard(printer: Printer): boolean {
  return pageOf(printer) === CARD_PAGE;
}

export interface PvcOptions {
  printer: Printer;
  /** Only applies to sheet printers, where the card can sit anywhere across the page. */
  alignment: Alignment;
  /** White margin inside the card, in mm. Takes priority over bleed. */
  border: number;
  /** How far the image extends past the card edge, in mm, so printing misses no edge. */
  bleed: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Slot {
  /** Where the physical card edge falls on the page. */
  trim: Rect;
  image: Rect;
}

export interface Placement {
  pageWidth: number;
  pageHeight: number;
  /**
   * Where each card side goes. A sheet printer gets both on one page, front then back, so they can
   * be cut from the same sheet. A card printer gets one slot, used again for each page.
   */
  slots: Slot[];
  /** True when front and back share a page. */
  sideBySide: boolean;
}

/** Space between the two cards, so the cut between them clips neither. */
const CARD_GAP = 2;

/** Alignment is horizontal only. Cards always print at the top of the sheet, nearest the leading edge. */
function alignedX(alignment: Alignment, pageWidth: number, width: number) {
  return {
    center: (pageWidth - width) / 2,
    left: PAGE_MARGIN,
    right: pageWidth - PAGE_MARGIN - width,
  }[alignment];
}

/** All measurements are millimetres, with the origin at the top-left of the page. */
export function computePlacement(options: PvcOptions): Placement {
  const { printer, alignment, border } = options;
  const bleed = border > 0 ? 0 : options.bleed;
  const page = pageOf(printer);
  const sideBySide = !printsOneCard(printer);

  // A border scales the image evenly to fit inside the margin, so the card is never stretched.
  const scale = Math.max(0, Math.min((CARD_W - 2 * border) / CARD_W, (CARD_H - 2 * border) / CARD_H));
  const width = border > 0 ? CARD_W * scale : CARD_W + 2 * bleed;
  const height = border > 0 ? CARD_H * scale : CARD_H + 2 * bleed;
  const slotAt = (x: number, y: number): Slot => ({
    trim: { x, y, width: CARD_W, height: CARD_H },
    image: { x: x + (CARD_W - width) / 2, y: y + (CARD_H - height) / 2, width, height },
  });

  if (!sideBySide) {
    return {
      pageWidth: CARD_W + 2 * bleed,
      pageHeight: CARD_H + 2 * bleed,
      slots: [slotAt(bleed, bleed)],
      sideBySide,
    };
  }

  const pairWidth = 2 * CARD_W + CARD_GAP;
  const x = alignedX(alignment, page.width, pairWidth);
  return {
    pageWidth: page.width,
    pageHeight: page.height,
    slots: [slotAt(x, PAGE_MARGIN), slotAt(x + CARD_W + CARD_GAP, PAGE_MARGIN)],
    sideBySide,
  };
}

/** Positions a preview of the image inside a card-shaped frame, matching what will print. */
export function previewImageStyle(options: Pick<PvcOptions, "border" | "bleed">): CSSProperties {
  const [{ trim, image }] = computePlacement({ printer: "card", alignment: "center", ...options }).slots;
  return {
    left: `${((image.x - trim.x) / CARD_W) * 100}%`,
    top: `${((image.y - trim.y) / CARD_H) * 100}%`,
    width: `${(image.width / CARD_W) * 100}%`,
    height: `${(image.height / CARD_H) * 100}%`,
    maxWidth: "none",
  };
}
