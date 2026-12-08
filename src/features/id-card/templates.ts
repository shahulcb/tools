import type { Quad } from "@/lib/image/quad";
import type { IdTypeId } from "./config";

export type SideKey = "front" | "back";

export interface Placement {
  pageIndex: number;
  quad: Quad;
}

type Template = Partial<Record<SideKey, Placement>>;
type Templates = Partial<Record<IdTypeId, Template>>;

const STORAGE_KEY = "id-card.crop-templates.v1";

function read(): Templates {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") as Templates;
  } catch {
    return {};
  }
}

/** A remembered crop position for an ID type. Holds only coordinates, never card contents. */
export function getTemplate(idType: IdTypeId): Template | undefined {
  return read()[idType];
}

export function saveTemplateSide(idType: IdTypeId, side: SideKey, placement: Placement) {
  try {
    const templates = read();
    templates[idType] = { ...templates[idType], [side]: placement };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(templates));
  } catch {
    // Storage can be blocked. The tool still works, the crop just isn't remembered.
  }
}
