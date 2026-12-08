import { canvasToDetectionRaster, canvasToRaster, imageFileToCanvas } from "@/lib/image/canvas";
import { detectCards } from "@/lib/image/detect-cards";
import { FULL_QUAD, type Raster } from "@/lib/image/quad";
import { renderPdfPages, type AskPassword } from "@/lib/pdf/render";
import { detectKind } from "@/lib/files/validate";
import type { IdTypeId } from "./config";
import { customPlan, type BuiltInCutRule, type CustomIdType } from "./custom-types";
import { identifyIdTypes, layoutFor, recogniseLayout } from "./layouts";
import type { PageSource } from "./regions";
import type { Placement, SideKey } from "./templates";

export interface LoadedFile {
  pages: HTMLCanvasElement[];
  skippedPages: number;
  /** Recognised from the PDF's text, when possible. */
  idType: IdTypeId | null;
  /** Every ID type the PDF's text points to. Empty for scans, photos and PDFs that are only pictures. */
  hints: IdTypeId[];
  /** Official layouts only exist in PDFs, so photos and scans skip recognising them. */
  isPdf: boolean;
}

export async function loadFile(file: File, askPassword: AskPassword): Promise<LoadedFile> {
  const kind = detectKind(new Uint8Array(await file.slice(0, 12).arrayBuffer()));
  if (kind === "pdf") {
    const { pages, totalPages, pageTexts } = await renderPdfPages(file, askPassword);
    const hints = identifyIdTypes(pageTexts.join("\n"));
    return { pages, skippedPages: totalPages - pages.length, idType: hints[0] ?? null, hints, isPdf: true };
  }
  return { pages: [await imageFileToCanvas(file)], skippedPages: 0, idType: null, hints: [], isPdf: false };
}

export function detectAll(pages: HTMLCanvasElement[]): Placement[] {
  return pages.flatMap((page, pageIndex) =>
    detectCards(canvasToDetectionRaster(page)).map((quad) => ({ pageIndex, quad })),
  );
}

export interface Plan {
  front?: Placement;
  back?: Placement;
  /** True when positions came from a template or detection, rather than defaulting to whole pages. */
  located: boolean;
}

/** Reading a page's pixels is slow, so pages are read only when a layout asks for them. */
function pageSource(pages: HTMLCanvasElement[]): PageSource {
  const rasters = new Map<number, Raster>();
  return {
    count: pages.length,
    raster: (index) => {
      let raster = rasters.get(index);
      if (!raster) rasters.set(index, (raster = canvasToRaster(pages[index])));
      return raster;
    },
  };
}

function locateKnownLayout(pages: HTMLCanvasElement[], idType: IdTypeId): Plan | null {
  const cards = layoutFor(idType)?.(pageSource(pages));
  return cards ? { front: cards.front, back: cards.back, located: true } : null;
}

/**
 * Works out which official document a PDF is, and where its cards are, with no help from the ID type picker.
 * The text decides first, then the layout of each page. Returns null when it isn't a document this knows.
 */
export function recogniseFile(file: LoadedFile): { idType: IdTypeId; plan: Plan } | null {
  if (!file.isPdf) return null;
  const found = recogniseLayout(pageSource(file.pages), file.hints);
  return found ? { idType: found.idType, plan: { front: found.cards.front, back: found.cards.back, located: true } } : null;
}

/**
 * Decides where each card side is within one file, in priority order:
 * new cutting an admin set for a fixed type, the official layout for known ID types, a remembered crop, auto crop,
 * then whole pages for the user to crop by hand.
 */
export function planFile(
  pages: HTMLCanvasElement[],
  options: {
    autoCrop: boolean;
    idType?: IdTypeId;
    template?: Partial<Record<SideKey, Placement>>;
    /** Where an admin said to cut, for a type they added. It is that type's official layout, so it comes before everything else. */
    custom?: Pick<CustomIdType, "front" | "back">;
    /** New cutting an admin set for a fixed type. It takes the place of the tool's own layout reader. */
    override?: BuiltInCutRule;
  },
): Plan {
  // Official layouts are exact, so they apply whether or not auto crop is on.
  if (options.override) {
    const planned = customPlan(options.override, pages.map((page) => ({ width: page.width, height: page.height })));
    if (planned) return { ...planned, located: true };
  }
  const known = options.idType ? locateKnownLayout(pages, options.idType) : null;
  if (known) return known;
  if (options.custom) {
    const planned = customPlan(options.custom, pages.map((page) => ({ width: page.width, height: page.height })));
    if (planned) return { ...planned, located: true };
  }
  const usable = (placement?: Placement) => placement && placement.pageIndex < pages.length;
  const { template } = options;
  if (usable(template?.front) || usable(template?.back)) {
    return {
      front: usable(template?.front) ? template?.front : undefined,
      back: usable(template?.back) ? template?.back : undefined,
      located: true,
    };
  }
  if (options.autoCrop) {
    const [front, back] = detectAll(pages);
    if (front) return { front, back, located: true };
  }
  return {
    front: { pageIndex: 0, quad: FULL_QUAD },
    back: pages.length > 1 ? { pageIndex: 1, quad: FULL_QUAD } : undefined,
    located: false,
  };
}
