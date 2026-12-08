import { create } from "zustand";
import { PAPERS, type GuideStyle, type Orientation, type Placement } from "@/features/photo-sheet/layout";
import { NEUTRAL_ADJUSTMENTS, type Adjustments } from "@/lib/image/adjust";
import { NEUTRAL_TONE, type Tone } from "@/lib/image/tone";
import type { FaceGeometry, Framing } from "./geometry";
import { PRESETS } from "./presets";
import type { SubjectMask } from "./render";

interface PassportState {
  source: HTMLCanvasElement | null;
  face: FaceGeometry | null;
  /** The automatic framing, which zoom and rotate are relative to and Reset returns to. */
  baseFraming: Framing | null;
  framing: Framing | null;
  mask: SubjectMask | null;
  presetId: string;
  customWidth: number;
  customHeight: number;
  background: string;
  adjustments: Adjustments;
  tone: Tone;
  /** -100 to 100, lightens or deepens dark areas. */
  shadows: number;
  dressOn: boolean;
  dressColour: string;
  dressTolerance: number;
  guides: boolean;
  downloadFormat: "jpeg" | "png";
  /** "official" uses the authority's exact pixels when it sets them. */
  downloadDpi: "official" | "300" | "600";
  paperId: string;
  copies: number;
  border: number;
  spacing: number;
  margin: number;
  orientation: Orientation;
  placement: Placement;
  guideStyle: GuideStyle;
  outline: boolean;
  /** The furthest step unlocked. Later steps stay locked until the one before is done. */
  reachedStep: number;
  set: (patch: Partial<Omit<PassportState, "set">>) => void;
}

export const usePassport = create<PassportState>((set) => ({
  source: null,
  face: null,
  baseFraming: null,
  framing: null,
  mask: null,
  presetId: PRESETS[0].id,
  customWidth: 35,
  customHeight: 45,
  background: PRESETS[0].background,
  adjustments: NEUTRAL_ADJUSTMENTS,
  tone: NEUTRAL_TONE,
  shadows: 0,
  dressOn: false,
  dressColour: "#1f2f5a",
  dressTolerance: 45,
  guides: true,
  downloadFormat: "jpeg",
  downloadDpi: "official",
  paperId: PAPERS[0].id,
  copies: 8,
  border: 1,
  spacing: 2,
  margin: PAPERS[0].margin,
  orientation: "portrait",
  placement: "top-centre",
  guideStyle: "dashed",
  outline: true,
  reachedStep: 1,
  set: (patch) => set(patch),
}));
