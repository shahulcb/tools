/** All measurements are millimetres, with the origin at the top-left of the paper. */
export interface Paper {
  id: string;
  label: string;
  width: number;
  height: number;
  margin: number;
}

export const PAPERS: Paper[] = [
  { id: "a4", label: "A4", width: 210, height: 297, margin: 5 },
  { id: "4x6", label: "4 × 6 inch", width: 101.6, height: 152.4, margin: 3 },
  { id: "5x7", label: "5 × 7 inch", width: 127, height: 177.8, margin: 3 },
  { id: "letter", label: "US Letter", width: 215.9, height: 279.4, margin: 5 },
];

export type Orientation = "portrait" | "landscape";

/** Turns the paper so its long side runs the requested way. */
export function orientPaper(paper: Paper, orientation: Orientation): Paper {
  const long = Math.max(paper.width, paper.height);
  const short = Math.min(paper.width, paper.height);
  return orientation === "portrait" ? { ...paper, width: short, height: long } : { ...paper, width: long, height: short };
}

/** Where the block of photos sits on the page. */
export type Placement = "top-left" | "top-centre" | "centre";

export interface SheetOptions {
  paper: Paper;
  photoWidth: number;
  photoHeight: number;
  /** White frame kept around each photo after cutting. */
  border: number;
  /** Space between framed photos. */
  spacing: number;
  copies: number;
  /** Clear edge of the paper. Defaults to the paper's own margin. */
  margin?: number;
  /** Defaults to top-centre. */
  placement?: Placement;
}

export interface PhotoPosition {
  /** The photo itself. */
  x: number;
  y: number;
  /** The frame, including the border, which is where cut lines go. */
  frameX: number;
  frameY: number;
}

export interface Sheet {
  perPage: number;
  pages: PhotoPosition[][];
  frameWidth: number;
  frameHeight: number;
}

const EPSILON = 1e-6;

export function computeSheet({ paper, photoWidth, photoHeight, border, spacing, copies, margin = paper.margin, placement = "top-centre" }: SheetOptions): Sheet {
  const frameWidth = photoWidth + 2 * border;
  const frameHeight = photoHeight + 2 * border;
  const fit = (available: number, frame: number) =>
    Math.max(0, Math.floor((available + spacing + EPSILON) / (frame + spacing)));
  const cols = fit(paper.width - 2 * margin, frameWidth);
  const rows = fit(paper.height - 2 * margin, frameHeight);
  const perPage = cols * rows;
  if (perPage === 0) return { perPage: 0, pages: [], frameWidth, frameHeight };

  const span = (count: number, frame: number) => count * frame + (count - 1) * spacing;
  const pages: PhotoPosition[][] = [];
  for (let start = 0; start < copies; start += perPage) {
    const count = Math.min(perPage, copies - start);
    // Centring uses the photos actually on this page, so a part-filled page still looks balanced.
    const usedCols = placement === "centre" ? Math.min(count, cols) : cols;
    const usedRows = Math.ceil(count / cols);
    const originX = placement === "top-left" ? margin : (paper.width - span(usedCols, frameWidth)) / 2;
    const originY = placement === "centre" ? (paper.height - span(usedRows, frameHeight)) / 2 : margin;
    const page: PhotoPosition[] = [];
    for (let slot = 0; slot < count; slot++) {
      const frameX = originX + (slot % cols) * (frameWidth + spacing);
      const frameY = originY + Math.floor(slot / cols) * (frameHeight + spacing);
      page.push({ x: frameX + border, y: frameY + border, frameX, frameY });
    }
    pages.push(page);
  }
  return { perPage, pages, frameWidth, frameHeight };
}

export type GuideStyle = "none" | "dashed" | "solid" | "corners";

export const GUIDE_STYLES: { id: GuideStyle; label: string }[] = [
  { id: "dashed", label: "Dashed lines around each photo" },
  { id: "solid", label: "Solid lines around each photo" },
  { id: "corners", label: "Corner marks only" },
  { id: "none", label: "No guidelines" },
];

export interface SheetMarks {
  guides: GuideStyle;
  /** A hairline on the photo's own edge, so a white background doesn't vanish into the paper. */
  outline: boolean;
}

export interface Segment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  dashed: boolean;
  /** Outline lines are lighter than cutting lines. */
  kind: "guide" | "outline";
}

const CORNER_MM = 3;

function rectSegments(x: number, y: number, width: number, height: number, dashed: boolean, kind: Segment["kind"]): Segment[] {
  return [
    { x1: x, y1: y, x2: x + width, y2: y, dashed, kind },
    { x1: x + width, y1: y, x2: x + width, y2: y + height, dashed, kind },
    { x1: x + width, y1: y + height, x2: x, y2: y + height, dashed, kind },
    { x1: x, y1: y + height, x2: x, y2: y, dashed, kind },
  ];
}

/** The lines drawn for one photo, shared by the preview, the PDF and the sheet image so they always match. */
export function markSegments(position: PhotoPosition, sheet: Sheet, photo: { width: number; height: number }, marks: SheetMarks): Segment[] {
  const { frameX: x, frameY: y } = position;
  const { frameWidth: w, frameHeight: h } = sheet;
  const segments: Segment[] = [];
  if (marks.guides === "dashed" || marks.guides === "solid") {
    segments.push(...rectSegments(x, y, w, h, marks.guides === "dashed", "guide"));
  } else if (marks.guides === "corners") {
    const lx = Math.min(CORNER_MM, w / 3);
    const ly = Math.min(CORNER_MM, h / 3);
    for (const [cx, cy, sx, sy] of [
      [x, y, 1, 1],
      [x + w, y, -1, 1],
      [x + w, y + h, -1, -1],
      [x, y + h, 1, -1],
    ]) {
      segments.push({ x1: cx, y1: cy, x2: cx + sx * lx, y2: cy, dashed: false, kind: "guide" });
      segments.push({ x1: cx, y1: cy, x2: cx, y2: cy + sy * ly, dashed: false, kind: "guide" });
    }
  }
  if (marks.outline) segments.push(...rectSegments(position.x, position.y, photo.width, photo.height, false, "outline"));
  return segments;
}

/** Line widths and dash pattern in mm, shared by every output. */
export const MARK_STYLE = {
  guide: { width: 0.15, colour: [0.55, 0.55, 0.55] as const },
  outline: { width: 0.08, colour: [0.75, 0.75, 0.75] as const },
  dash: [1, 0.8],
};
