/** All measurements are millimetres, with the origin at the top-left of the page. */
export interface Paper {
  id: string;
  label: string;
  width: number;
  height: number;
}

export const PAPERS: Paper[] = [
  { id: "a4", label: "A4", width: 210, height: 297 },
  { id: "letter", label: "US Letter", width: 215.9, height: 279.4 },
  { id: "a5", label: "A5", width: 148, height: 210 },
];

export type Orientation = "portrait" | "landscape";

export function orientPaper(paper: Paper, orientation: Orientation): Paper {
  const long = Math.max(paper.width, paper.height);
  const short = Math.min(paper.width, paper.height);
  return orientation === "portrait" ? { ...paper, width: short, height: long } : { ...paper, width: long, height: short };
}

export interface Cell {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Grid {
  cols: number;
  rows: number;
  perPage: number;
  cells: Cell[];
}

export interface GridOptions {
  paper: Paper;
  margin: number;
  spacing: number;
  /** How many scans share a page. Null fits them all on one page. */
  perPage: number | null;
  count: number;
  /** Average width ÷ height of the scans, so the cells end up a similar shape. */
  aspect: number;
}

/**
 * Picks the grid for a page. Among the arrangements that hold `perPage` scans it prefers the
 * one wasting fewest slots, then the one whose cells are closest in shape to the scans — so
 * two landscape cards stack one above the other rather than standing side by side.
 */
export function chooseGrid({ paper, margin, spacing, perPage, count, aspect }: GridOptions): Grid {
  const wanted = Math.max(1, perPage ?? Math.max(1, count));
  const usableWidth = paper.width - 2 * margin;
  const usableHeight = paper.height - 2 * margin;

  let best: { cols: number; rows: number; score: number } | null = null;
  for (let cols = 1; cols <= wanted; cols++) {
    const rows = Math.ceil(wanted / cols);
    const cellWidth = (usableWidth - (cols - 1) * spacing) / cols;
    const cellHeight = (usableHeight - (rows - 1) * spacing) / rows;
    if (cellWidth <= 0 || cellHeight <= 0) continue;
    const waste = cols * rows - wanted;
    // Compare shapes as a ratio, so a cell twice as wide scores the same as one twice as tall.
    const shape = Math.abs(Math.log(cellWidth / cellHeight) - Math.log(aspect));
    const score = waste * 10 + shape;
    if (!best || score < best.score) best = { cols, rows, score };
  }
  const { cols, rows } = best ?? { cols: 1, rows: 1 };

  const cellWidth = (usableWidth - (cols - 1) * spacing) / cols;
  const cellHeight = (usableHeight - (rows - 1) * spacing) / rows;
  const cells: Cell[] = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      cells.push({
        x: margin + col * (cellWidth + spacing),
        y: margin + row * (cellHeight + spacing),
        width: cellWidth,
        height: cellHeight,
      });
    }
  }
  return { cols, rows, perPage: cols * rows, cells };
}

/** Centres a scan inside its cell at the largest size that still shows all of it. */
export function fitInside(cell: Cell, aspect: number): Cell {
  const scale = Math.min(cell.width / aspect, cell.height);
  const width = scale * aspect;
  const height = scale;
  return { x: cell.x + (cell.width - width) / 2, y: cell.y + (cell.height - height) / 2, width, height };
}

/** Something to place on a sheet, in millimetres. */
export interface SizedItem {
  width: number;
  height: number;
}

export interface Placement extends Cell {
  /** Which sheet, counting from 0. */
  page: number;
}

/**
 * Lays items out at their real size, left to right in rows and top to bottom, starting a new sheet when one is full.
 * They stay in the order given. An item too big for the sheet is shrunk until it fits, and nothing else is scaled.
 */
export function packShelves(items: SizedItem[], paper: Paper, margin: number, spacing: number): { placements: Placement[]; pages: number } {
  const usableWidth = Math.max(1, paper.width - 2 * margin);
  const usableHeight = Math.max(1, paper.height - 2 * margin);
  const placements: Placement[] = [];
  let page = 0;
  let cursorX = 0;
  let shelfY = 0;
  let shelfHeight = 0;

  for (const item of items) {
    const scale = Math.min(1, usableWidth / item.width, usableHeight / item.height);
    const width = item.width * scale;
    const height = item.height * scale;
    if (cursorX > 0 && cursorX + width > usableWidth + 1e-6) {
      shelfY += shelfHeight + spacing;
      cursorX = 0;
      shelfHeight = 0;
    }
    if (shelfY + height > usableHeight + 1e-6) {
      page++;
      shelfY = 0;
      cursorX = 0;
      shelfHeight = 0;
    }
    placements.push({ page, x: margin + cursorX, y: margin + shelfY, width, height });
    cursorX += width + spacing;
    shelfHeight = Math.max(shelfHeight, height);
  }
  return { placements, pages: Math.max(1, page + 1) };
}
