import { create } from "zustand";
import { LAMINATION_ID_TYPES } from "@/features/id-card/config";
import { createSidesStore } from "@/features/id-card/sides-store";
import { POUCHES } from "./config";

export interface SheetImage {
  blob: Blob;
  url: string;
}

export interface SheetItem {
  id: string;
  front: SheetImage;
  back: SheetImage | null;
}

interface LaminationState {
  onA4: boolean;
  pouchId: string;
  cutMarks: boolean;
  sheet: SheetItem[];
  set: (patch: Partial<Pick<LaminationState, "onA4" | "pouchId" | "cutMarks">>) => void;
  addToSheet: (item: SheetItem) => void;
  removeFromSheet: (id: string) => void;
  clearSheet: () => void;
}

function revoke(item: SheetItem) {
  URL.revokeObjectURL(item.front.url);
  if (item.back) URL.revokeObjectURL(item.back.url);
}

export const useLaminationSides = createSidesStore(LAMINATION_ID_TYPES[0].id);

export const useLamination = create<LaminationState>((set, get) => ({
  onA4: true,
  pouchId: POUCHES[0].id,
  cutMarks: true,
  sheet: [],
  set: (patch) => set(patch),
  addToSheet: (item) => set({ sheet: [...get().sheet, item] }),
  removeFromSheet: (id) => {
    const { sheet } = get();
    const item = sheet.find((entry) => entry.id === id);
    if (item) revoke(item);
    set({ sheet: sheet.filter((entry) => entry.id !== id) });
  },
  clearSheet: () => {
    get().sheet.forEach(revoke);
    set({ sheet: [] });
  },
}));
