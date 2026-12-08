import { create } from "zustand";
import type { FaceGeometry, Framing } from "@/features/passport-photo-creator/geometry";
import type { SubjectMask } from "@/features/passport-photo-creator/render";
import { PSC_PRESETS } from "./presets";

/** Changes the user made on top of the automatic framing. */
export interface Adjust {
  dx: number;
  dy: number;
  zoom: number;
  rotation: number;
}

export const NO_ADJUST: Adjust = { dx: 0, dy: 0, zoom: 1, rotation: 0 };

/** A box drawn in Manual crop. It only applies at the output size it was drawn for. */
export interface ManualCrop {
  framing: Framing;
  width: number;
  height: number;
}

interface PscState {
  presetId: string;
  custom: { photo: { width: number; height: number; maxKb: number }; signature: { width: number; height: number; maxKb: number } };
  photo: { source: HTMLCanvasElement | null; face: FaceGeometry | null; mask: SubjectMask | null; adjust: Adjust; manual: ManualCrop | null; enhance: boolean };
  text: { name: string; date: string; nameSize: number; dateSize: number };
  signature: { source: HTMLCanvasElement | null; adjust: Adjust; clean: number; manual: ManualCrop | null };
  set: (patch: Partial<Omit<PscState, "set">>) => void;
}

export const usePsc = create<PscState>((set) => ({
  presetId: PSC_PRESETS[0].id,
  custom: { photo: { width: 150, height: 200, maxKb: 30 }, signature: { width: 150, height: 100, maxKb: 30 } },
  photo: { source: null, face: null, mask: null, adjust: NO_ADJUST, manual: null, enhance: false },
  // Font sizes are the numbers shown on screen; see FONT_DISPLAY_SCALE.
  text: { name: "", date: "", nameSize: 25, dateSize: 25 },
  signature: { source: null, adjust: NO_ADJUST, clean: 100, manual: null },
  set: (patch) => set(patch),
}));
