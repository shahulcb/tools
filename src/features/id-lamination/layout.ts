/** All measurements are millimetres, with the origin at the top-left of the page. */
export const CARD_W = 85.6;
export const CARD_H = 54;
export const A4_W = 210;
export const A4_H = 297;
/** Most office printers can't print closer to the paper edge than this. */
export const PAGE_MARGIN = 5;

const CUT_MARK_LENGTH = 3;
const CUT_MARK_OFFSET = 0.5;
const EPSILON = 1e-6;

export type Arrangement = "side-by-side" | "top-bottom";

export interface Pouch {
  id: string;
  label: string;
  /** Null means no pouch spacing, so cards sit only `gap` apart. */
  size: { long: number; short: number } | null;
}

export interface LayoutOptions {
  pouch: Pouch["size"];
  arrangement: Arrangement;
  gap: number;
  onA4: boolean;
}

export interface Position {
  x: number;
  y: number;
}

export interface Slot {
  front: Position;
  back: Position;
}

export interface Layout {
  pageWidth: number;
  pageHeight: number;
  capacity: number;
  slots: Slot[];
}

export function computeLayout({ pouch, arrangement, gap, onA4 }: LayoutOptions): Layout {
  const cellW = pouch?.long ?? CARD_W;
  const cellH = pouch?.short ?? CARD_H;
  const sideBySide = arrangement === "side-by-side";
  const pairW = sideBySide ? 2 * cellW + gap : cellW;
  const pairH = sideBySide ? cellH : 2 * cellH + gap;

  const pageWidth = onA4 ? A4_W : pairW + 2 * PAGE_MARGIN;
  const pageHeight = onA4 ? A4_H : pairH + 2 * PAGE_MARGIN;
  const fit = (available: number, pair: number) => Math.floor((available + gap + EPSILON) / (pair + gap));
  const cols = onA4 ? fit(A4_W - 2 * PAGE_MARGIN, pairW) : 1;
  const rows = onA4 ? fit(A4_H - 2 * PAGE_MARGIN, pairH) : 1;

  const gridWidth = cols * pairW + Math.max(0, cols - 1) * gap;
  const originX = (pageWidth - gridWidth) / 2;
  const insetX = (cellW - CARD_W) / 2;
  const insetY = (cellH - CARD_H) / 2;

  const slots: Slot[] = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const x = originX + col * (pairW + gap);
      const y = PAGE_MARGIN + row * (pairH + gap);
      slots.push({
        front: { x: x + insetX, y: y + insetY },
        back: sideBySide
          ? { x: x + cellW + gap + insetX, y: y + insetY }
          : { x: x + insetX, y: y + cellH + gap + insetY },
      });
    }
  }
  return { pageWidth, pageHeight, capacity: slots.length, slots };
}

/** Splits items into pages of the given capacity. */
export function paginate<T>(items: T[], capacity: number): T[][] {
  if (capacity <= 0) return [];
  const pages: T[][] = [];
  for (let i = 0; i < items.length; i += capacity) pages.push(items.slice(i, i + capacity));
  return pages;
}

export interface Line {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** Eight short ticks just outside a card's corners. Draw them first so cards cover any overlap. */
export function cutMarks({ x, y }: Position): Line[] {
  const right = x + CARD_W;
  const bottom = y + CARD_H;
  const near = CUT_MARK_OFFSET;
  const far = CUT_MARK_OFFSET + CUT_MARK_LENGTH;
  return [
    { x1: x - far, y1: y, x2: x - near, y2: y },
    { x1: x, y1: y - far, x2: x, y2: y - near },
    { x1: right + near, y1: y, x2: right + far, y2: y },
    { x1: right, y1: y - far, x2: right, y2: y - near },
    { x1: x - far, y1: bottom, x2: x - near, y2: bottom },
    { x1: x, y1: bottom + near, x2: x, y2: bottom + far },
    { x1: right + near, y1: bottom, x2: right + far, y2: bottom },
    { x1: right, y1: bottom + near, x2: right, y2: bottom + far },
  ];
}
