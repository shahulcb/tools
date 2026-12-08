import { create } from "zustand";
import { NEUTRAL_ADJUSTMENTS, type Adjustments } from "@/lib/image/adjust";
import { canvasToRaster } from "@/lib/image/canvas";
import { warpQuad } from "@/lib/image/perspective";
import type { Quad, Raster } from "@/lib/image/quad";
import { CARD_PIXELS, type IdTypeId } from "./config";
import type { SideKey } from "./templates";

export interface Side {
  pages: HTMLCanvasElement[];
  pageIndex: number;
  quad: Quad;
  /** The straightened card at print resolution, before adjustments. */
  card: Raster;
}

export interface SidesState {
  idType: IdTypeId;
  autoCrop: boolean;
  adjustments: Adjustments;
  front: Side | null;
  back: Side | null;
  set: (patch: Partial<Pick<SidesState, "idType" | "autoCrop" | "adjustments">>) => void;
  placeSide: (side: SideKey, pages: HTMLCanvasElement[], pageIndex: number, quad: Quad) => void;
  clearSide: (side: SideKey) => void;
}

/** Each tool gets its own store, so a card open in one tool doesn't appear in another. */
export function createSidesStore(defaultIdType: IdTypeId) {
  return create<SidesState>((set) => ({
    idType: defaultIdType,
    autoCrop: true,
    adjustments: NEUTRAL_ADJUSTMENTS,
    front: null,
    back: null,
    set: (patch) => set(patch),
    placeSide: (side, pages, pageIndex, quad) => {
      const card = warpQuad(canvasToRaster(pages[pageIndex]), quad, CARD_PIXELS.width, CARD_PIXELS.height);
      set({ [side]: { pages, pageIndex, quad, card } });
    },
    clearSide: (side) => set({ [side]: null }),
  }));
}

export type SidesStore = ReturnType<typeof createSidesStore>;
