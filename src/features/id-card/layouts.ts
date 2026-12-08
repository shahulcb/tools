import { rotateQuadClockwise, type Quad, type Raster } from "@/lib/image/quad";
import type { BuiltInIdTypeId, IdTypeId } from "./config";
import {
  boxToQuad,
  denseRuns,
  detectBoxesIn,
  inkBands,
  inkBounds,
  isCardShaped,
  type Box,
  type PageSource,
  stripColour,
  toBox,
  trimToSolid,
} from "./regions";
import type { Placement } from "./templates";

/** Below this brightness (0–255) a pixel counts as ink. */
const INK = 100;
/** A frame line runs through at least this much of the page. */
const FRAME_LINE = 0.5;
/** The e-Aadhaar cut line sits about 74% of the way down the frame. Search a wide band around it. */
const CUT_LINE_BAND = { from: 0.6, to: 0.85 };
const CARD_ASPECT = { min: 1.4, max: 1.8 };
/** Frame lines are thin. Anything thicker is a filled area, such as a dark card design. */
const MAX_LINE_THICKNESS = 0.01;

interface Run {
  start: number;
  end: number;
}

function inkAt({ data, width }: Raster, x: number, y: number): boolean {
  const i = (y * width + x) * 4;
  return data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114 < INK;
}

function runsAbove(values: number[], threshold: number): Run[] {
  const runs: Run[] = [];
  let start = -1;
  values.forEach((value, index) => {
    if (value > threshold && start < 0) start = index;
    if (value <= threshold && start >= 0) {
      runs.push({ start, end: index - 1 });
      start = -1;
    }
  });
  if (start >= 0) runs.push({ start, end: values.length - 1 });
  return runs;
}

/** Lengths of consecutive ink pixels along a row. */
function inkRuns(raster: Raster, y: number, from: number, to: number): number[] {
  const lengths: number[] = [];
  let length = 0;
  for (let x = from; x <= to; x++) {
    if (inkAt(raster, x, y)) length++;
    else if (length > 0) {
      lengths.push(length);
      length = 0;
    }
  }
  if (length > 0) lengths.push(length);
  return lengths;
}

/**
 * A dashed line is many marks of the same length spread across the row.
 * Text also leaves many marks, but of uneven lengths, and solid lines leave one long mark.
 */
function isDashedRow(raster: Raster, y: number, from: number, to: number): boolean {
  const lengths = inkRuns(raster, y, from, to);
  if (lengths.length < 30) return false;
  const sorted = [...lengths].sort((a, b) => a - b);
  const median = sorted[sorted.length >> 1];
  if (median < (to - from) * 0.003) return false;
  const regular = lengths.filter((length) => length >= median * 0.6 && length <= median * 1.5).length;
  const coverage = lengths.reduce((sum, length) => sum + length, 0) / (to - from + 1);
  return regular / lengths.length >= 0.75 && coverage >= 0.2 && coverage <= 0.8;
}

function rectQuad(left: number, top: number, right: number, bottom: number, raster: Raster): Quad {
  const x0 = left / raster.width;
  const x1 = (right + 1) / raster.width;
  const y0 = top / raster.height;
  const y1 = (bottom + 1) / raster.height;
  return [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ];
}

/**
 * Finds the cut-out card at the bottom of a UIDAI e-Aadhaar letter: front on the left, back on the right.
 * It reads the page's own lines (outer frame, centre divider and dashed cut line), so it adapts to
 * small differences in page size and position. Returns null for anything that isn't laid out this way.
 */
export function locateAadhaarCards(raster: Raster): [Quad, Quad] | null {
  const { width, height } = raster;
  if (width < 200 || height < 200) return null;

  const columnInk: number[] = [];
  for (let x = 0; x < width; x++) {
    let count = 0;
    for (let y = 0; y < height; y += 2) if (inkAt(raster, x, y)) count++;
    columnInk.push(count / Math.ceil(height / 2));
  }
  const verticals = runsAbove(columnInk, FRAME_LINE).filter((run) => run.end - run.start < width * MAX_LINE_THICKNESS);
  const left = verticals.find((run) => run.start < width * 0.2);
  const right = [...verticals].reverse().find((run) => run.end > width * 0.8);
  const centre = verticals.filter((run) => run.start > width * 0.4 && run.end < width * 0.6);
  if (!left || !right || centre.length === 0) return null;
  const frontRight = centre[0].start - 1;
  const backLeft = centre[centre.length - 1].end + 1;

  const rowInk: number[] = [];
  for (let y = 0; y < height; y++) {
    let count = 0;
    for (let x = left.end + 1; x < right.start; x += 2) if (inkAt(raster, x, y)) count++;
    rowInk.push(count / Math.ceil((right.start - left.end - 1) / 2));
  }
  const horizontals = runsAbove(rowInk, FRAME_LINE * 1.2);
  const top = horizontals.find((run) => run.end < height * 0.35 && run.end - run.start < height * MAX_LINE_THICKNESS);
  const lowest = [...horizontals].reverse().find((run) => run.start > height * 0.65);
  if (!top || !lowest) return null;
  // A dark card design can run into the bottom line, so measure that line from its outer edge,
  // assuming it's as thick as the top line.
  const bottom = { start: lowest.end - (top.end - top.start), end: lowest.end };

  const frameHeight = bottom.start - top.end;
  let cutLineEnd = -1;
  const searchFrom = Math.round(top.end + frameHeight * CUT_LINE_BAND.from);
  const searchTo = Math.round(top.end + frameHeight * CUT_LINE_BAND.to);
  for (let y = searchFrom; y <= searchTo; y++) {
    const dashed =
      isDashedRow(raster, y, left.end + 1, frontRight) && isDashedRow(raster, y, backLeft, right.start - 1);
    if (dashed) cutLineEnd = y;
    else if (cutLineEnd >= 0) break;
  }
  if (cutLineEnd < 0) return null;

  const cardTop = cutLineEnd + 1;
  const cardBottom = bottom.start - 1;
  const front = rectQuad(left.end + 1, cardTop, frontRight, cardBottom, raster);
  const back = rectQuad(backLeft, cardTop, right.start - 1, cardBottom, raster);
  const aspect = (frontRight - left.end) / (cardBottom - cardTop + 1);
  const backAspect = (right.start - backLeft) / (cardBottom - cardTop + 1);
  const isCard = (value: number) => value >= CARD_ASPECT.min && value <= CARD_ASPECT.max;
  return isCard(aspect) && isCard(backAspect) ? [front, back] : null;
}

/** Where the front, and the back when the file has one, are in a file. */
export interface KnownCards {
  front: Placement;
  back?: Placement;
}

/** Reads one kind of official PDF. Returns null when the file isn't laid out that way, so other methods are tried. */
export type Locator = (pages: PageSource) => KnownCards | null;

/** Card sides in a file can differ a little in size; beyond this they are probably not the same layout. */
const SAME_SIZE = 0.08;

/** How much of the page a box covers, and where it sits, as fractions. Layouts use it to tell look-alike pages apart. */
function share(box: Box, { width, height }: Raster) {
  return {
    left: box.left / width,
    top: box.top / height,
    right: box.right / width,
    bottom: box.bottom / height,
    width: (box.right - box.left) / width,
    height: (box.bottom - box.top) / height,
  };
}

/** Places a box on a page. Portrait cards are turned to landscape, as the card frame is landscape. */
function place(pages: PageSource, pageIndex: number, box: Box): Placement {
  const raster = pages.raster(pageIndex);
  const quad = boxToQuad(box, raster);
  return { pageIndex, quad: box.bottom - box.top > box.right - box.left ? rotateQuadClockwise(quad) : quad };
}

function similarSize(a: Box, b: Box): boolean {
  const close = (x: number, y: number) => Math.abs(x - y) <= Math.max(x, y) * SAME_SIZE;
  return close(a.right - a.left, b.right - b.left) && close(a.bottom - a.top, b.bottom - b.top);
}

/** The e-Aadhaar letter, one page with the cut-out card at the bottom. */
const locateAadhaar: Locator = (pages) => {
  for (let index = 0; index < pages.count; index++) {
    const cards = locateAadhaarCards(pages.raster(index));
    if (cards) return { front: { pageIndex: index, quad: cards[0] }, back: { pageIndex: index, quad: cards[1] } };
  }
  return null;
};

/** ABHA: one page, the card on top and its instruction card below, split by a blank gap. */
const locateAbha: Locator = (pages) => {
  if (pages.count === 0) return null;
  const raster = pages.raster(0);
  const bands = inkBands(raster, 30, Math.max(4, Math.round(raster.height * 0.008))).filter((band) => band.end - band.start > raster.height * 0.1);
  if (bands.length !== 2) return null;
  const boxes = bands.map((band) =>
    inkBounds(raster, { left: 0, right: 1, top: band.start / raster.height, bottom: band.end / raster.height }, 30),
  );
  const [front, back] = boxes;
  if (!front || !back || !isCardShaped(front) || !isCardShaped(back) || !similarSize(front, back)) return null;
  return { front: place(pages, 0, front), back: place(pages, 0, back) };
};

/** Driving licence: the front is page 1 and the back is page 2, each page being just the card. */
const locateLicence: Locator = (pages) => {
  if (pages.count === 0) return null;
  const first = pages.raster(0);
  const front = inkBounds(first);
  // The card fills the page, which is what tells it from the registration certificate's small card.
  if (!front || !isCardShaped(front) || share(front, first).width < 0.85 || share(front, first).height < 0.7) return null;
  const back = pages.count > 1 ? inkBounds(pages.raster(1)) : null;
  return {
    front: place(pages, 0, front),
    back: back && isCardShaped(back) ? place(pages, 1, back) : undefined,
  };
};

/**
 * Registration certificate: a card at the top-left of each page. The back's top edge fades to white, so
 * it is cut with the same rectangle as the front instead of being measured.
 */
const locateVehicleRc: Locator = (pages) => {
  if (pages.count === 0) return null;
  const first = pages.raster(0);
  const front = inkBounds(first);
  if (!front || !isCardShaped(front)) return null;
  // A small card in the page's top-left corner, with the rest of the page empty.
  const where = share(front, first);
  if (where.left > 0.03 || where.top > 0.03 || where.width > 0.6 || where.height > 0.3) return null;
  let hasBack = false;
  if (pages.count > 1) {
    const second = pages.raster(1);
    const ink = inkBounds(second);
    const slack = (front.right - front.left) * 0.03;
    hasBack = !!ink && ink.left >= front.left - slack && ink.right <= front.right + slack && ink.bottom <= front.bottom + slack;
  }
  return { front: place(pages, 0, front), back: hasBack ? place(pages, 1, front) : undefined };
};

/**
 * Kerala Pravasi Welfare Board card: a portrait card at the top-left of page 1 (front) and page 2 (back).
 * Its top is white on a white page, so the box has to be found from a barely-there tint.
 */
const locateWelfareCard: Locator = (pages) => {
  if (pages.count === 0) return null;
  const measure = (index: number): Box | null => {
    const raster = pages.raster(index);
    const rough = inkBounds(raster, { left: 0, top: 0, right: 1, bottom: 1 }, 2);
    // The coloured bars run about 1% wider than the card, so trim to the card body to leave no white sliver.
    return rough ? trimToSolid(raster, rough, { minDensity: 0.4, sensitivity: 2 }) : null;
  };
  const first = pages.raster(0);
  const front = measure(0);
  if (!front || !isCardShaped(front)) return null;
  // A tall card against the left edge, about two thirds of the page wide, with blank paper to its right.
  const where = share(front, first);
  if (where.left > 0.03 || where.width < 0.5 || where.width > 0.85 || where.height < 0.85) return null;
  const back = pages.count > 1 ? measure(1) : null;
  return {
    front: place(pages, 0, front),
    back: back && isCardShaped(back) && similarSize(front, back) ? place(pages, 1, back) : undefined,
  };
};

/**
 * NORKA Pravasi ID letter: the cut-out front and back sit side by side below the scissors line.
 * The front is the only thing in the left half below the scissors line. The back is white at the top, so it is taken as the front's height
 * and the left and right edges of the coloured band along its bottom.
 */
const locateNorka: Locator = (pages) => {
  for (let index = 0; index < pages.count; index++) {
    const raster = pages.raster(index);
    // Nothing else sits in this part of the page, and the card's own header and footer bands reach its edges.
    const front = inkBounds(raster, { left: 0, top: 0.44, right: 0.5, bottom: 0.9 });
    if (!front || !isCardShaped(front) || front.bottom - front.top < front.right - front.left) continue;
    // The front has a solid coloured band along its top and another along its bottom. Text doesn't.
    const height = front.bottom - front.top;
    const rows = denseRuns(raster, "y", front, { minDensity: 0.9, minGap: 2 });
    const solid = (run: { start: number; end: number }, edge: number, atTop: boolean, minLength: number) =>
      run.end - run.start >= height * minLength && Math.abs((atTop ? run.start : run.end) - edge) <= height * 0.03;
    if (!rows.some((run) => solid(run, front.top, true, 0.1)) || !rows.some((run) => solid(run, front.bottom, false, 0.04))) continue;
    const band = inkBounds(raster, {
      left: 0.5,
      top: (front.top + 0.4 * (front.bottom - front.top)) / raster.height,
      right: 1,
      bottom: Math.min(1, (front.bottom + 6) / raster.height),
    });
    if (!band) continue;
    const width = front.right - front.left;
    const back = { left: band.left, right: band.left + width, top: front.top, bottom: front.bottom };
    if (Math.abs(band.right - band.left - width) > width * 0.15 || back.right > raster.width) continue;
    return { front: place(pages, index, front), back: place(pages, index, back) };
  }
  return null;
};

/**
 * e-EPIC voter card: two cards side by side between dashed lines near the top. They are the same height and
 * level with each other, each a good part of the page wide, and the pair spans most of the page's width.
 */
const locateVoter: Locator = (pages) => {
  for (let index = 0; index < pages.count; index++) {
    const raster = pages.raster(index);
    const cards = detectBoxesIn(raster, { left: 0, top: 0.08, right: 1, bottom: 0.36 })
      .filter(isCardShaped)
      .sort((a, b) => a.left - b.left);
    if (cards.length !== 2 || !similarSize(cards[0], cards[1])) continue;
    const [front, back] = cards;
    const gap = (back.left - front.right) / raster.width;
    const level = Math.abs(front.top - back.top) / raster.height;
    const span = (back.right - front.left) / raster.width;
    const width = (front.right - front.left) / raster.width;
    if (width < 0.3 || gap < 0.02 || gap > 0.12 || level > 0.015 || span < 0.8) continue;
    return { front: place(pages, index, front), back: place(pages, index, back) };
  }
  return null;
};

/**
 * Instant e-PAN: the cut-out front and back sit side by side, on a tinted panel inside a dashed box at the
 * foot of the page. The cards are centred on the page, so the tint is read from the gap between them. Card
 * faces differ from it almost everywhere, while the dashes are thin, so columns and rows that are mostly
 * different belong to the cards.
 */
const locateInstantPan: Locator = (pages) => {
  for (let index = 0; index < pages.count; index++) {
    const raster = pages.raster(index);
    const zone = toBox({ left: 0.08, top: 0.7, right: 0.92, bottom: 0.97 }, raster);
    const background = stripColour(raster, Math.round(raster.width / 2), zone.top, zone.bottom);
    const options = { sensitivity: 45, background };
    const height = zone.bottom - zone.top;
    const columns = denseRuns(
      raster,
      "x",
      { left: zone.left, right: zone.right, top: zone.top + Math.round(height * 0.25), bottom: zone.top + Math.round(height * 0.75) },
      { ...options, minDensity: 0.7, minGap: Math.max(3, Math.round(raster.width * 0.003)) },
    ).filter((run) => run.end - run.start > raster.width * 0.15);
    if (columns.length !== 2) continue;
    const sides: Box[] = [];
    for (const column of columns) {
      const inset = Math.round((column.end - column.start) * 0.1);
      const rows = denseRuns(
        raster,
        "y",
        { left: column.start + inset, right: column.end - inset, top: zone.top, bottom: zone.bottom },
        { ...options, minDensity: 0.6, minGap: 3 },
      ).sort((a, b) => b.end - b.start - (a.end - a.start))[0];
      if (rows) sides.push({ left: column.start, right: column.end, top: rows.start, bottom: rows.end });
    }
    if (sides.length !== 2) continue;
    // Both cards are the same height, so cut them to the same rows.
    const top = Math.min(sides[0].top, sides[1].top);
    const bottom = Math.max(sides[0].bottom, sides[1].bottom);
    const [front, back] = sides.map((side) => ({ ...side, top, bottom }));
    if (isCardShaped(front) && isCardShaped(back) && similarSize(front, back)) {
      return { front: place(pages, index, front), back: place(pages, index, back) };
    }
  }
  return null;
};

/** ID types whose official PDFs have a fixed layout that can be read exactly. */
export const LAYOUTS: Partial<Record<BuiltInIdTypeId, Locator>> = {
  aadhaar: locateAadhaar,
  abha: locateAbha,
  license: locateLicence,
  vrc: locateVehicleRc,
  knrk: locateWelfareCard,
  norka_new: locateNorka,
  norka_care: locateNorka,
  norka: locateNorka,
  voterid_new: locateVoter,
  ipan: locateInstantPan,
};

/** The fixed layout for a type, or undefined for one with none, which includes every type an admin added. */
export function layoutFor(id: string): Locator | undefined {
  return LAYOUTS[id as BuiltInIdTypeId];
}

/**
 * ID types a PDF's text points to, best first. Scans and photos have no text, so they give none, and some
 * official PDFs are only images; those are recognised by their layout instead.
 * One document can fit several types when they share a layout, such as the NORKA cards.
 */
export function identifyIdTypes(text: string): IdTypeId[] {
  const normalised = text.replace(/\s+/g, " ");
  const found: IdTypeId[] = [];
  if (/Unique Identification Authority of India/i.test(normalised) || (/Aadhaar/i.test(normalised) && /\bVID\b/.test(normalised))) {
    found.push("aadhaar");
  }
  if (/Indian Union Driving Licen[cs]e/i.test(normalised)) found.push("license");
  if (/Vehicle Registration Certificate/i.test(normalised)) found.push("vrc");
  // The ABHA number and address (91-0000-0000-0000, 91000000000000@abdm) are the only text on the card's front.
  if (/\b\d{14}@(?:abdm|sbx)\b/i.test(normalised) || /Ayushman Bharat Health Account/i.test(normalised)) found.push("abha");
  if (/NORKA PRAVASI ID CARD/i.test(normalised)) found.push("norka_new", "norka_care", "norka");
  if (/Kerala Pravasi Welfare Board|pravasikerala\.org|KNRKWB/i.test(normalised)) found.push("knrk");
  return found;
}

/** The ID type a PDF's text points to, or null. */
export function identifyIdType(text: string): IdTypeId | null {
  return identifyIdTypes(text)[0] ?? null;
}

/**
 * Tells which official layout a PDF has, by trying each layout against its pages. Every layout rejects pages
 * that aren't its own, so the first one that fits is the document. Types the text points to go first, and
 * the rest are tried most distinctive first, so a PDF with no text, like the e-EPIC and Instant PAN, is still found.
 */
export function recogniseLayout(pages: PageSource, hints: readonly IdTypeId[] = []): { idType: IdTypeId; cards: KnownCards } | null {
  const order = [...new Set<IdTypeId>([...hints, ...RECOGNITION_ORDER])];
  for (const idType of order) {
    const cards = layoutFor(idType)?.(pages);
    if (cards) return { idType, cards };
  }
  return null;
}

/** NORKA's three card types share one layout, so only the first is tried here. The text decides which one it is called. */
const RECOGNITION_ORDER: IdTypeId[] = ["aadhaar", "ipan", "voterid_new", "abha", "norka_new", "license", "vrc", "knrk"];
