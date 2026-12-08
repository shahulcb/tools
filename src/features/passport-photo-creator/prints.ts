import type { DetectedItem } from "@/lib/image/detect-items";
import type { Quad } from "@/lib/image/quad";
import type { FaceGeometry } from "./geometry";

type Size = { width: number; height: number };

/** A print has background on every side. A person standing against a wall runs off the bottom edge. */
const EDGE_MARGIN = 0.005;
/** Height over width of passport, stamp and square prints, with room for tilt. */
const PRINT_ASPECT = { min: 0.9, max: 1.7 };
/** In a portrait print the face takes up much of the height. Less than this is a picture frame or doorway. */
const MIN_FACE_HEIGHT = 0.25;

/**
 * Which detected items could be a printed portrait, largest first. When a face is already known, only items holding it.
 * `scanned` is the size of the copy the items were detected on.
 */
export function pickPrints(items: DetectedItem[], scanned: Size, image: Size, face: FaceGeometry | null): Quad[] {
  return items
    .filter(({ quad, width, height }) => {
      const aspect = height / width;
      if (aspect < PRINT_ASPECT.min || aspect > PRINT_ASPECT.max) return false;
      if (quad.some((p) => Math.min(p.x, p.y) <= EDGE_MARGIN || Math.max(p.x, p.y) >= 1 - EDGE_MARGIN)) return false;
      if (!face) return true;

      const xs = quad.map((p) => p.x * image.width);
      const ys = quad.map((p) => p.y * image.height);
      const inside = [face.leftEye, face.rightEye, face.chin].every(
        (p) => p.x > Math.min(...xs) && p.x < Math.max(...xs) && p.y > Math.min(...ys) && p.y < Math.max(...ys),
      );
      const itemHeight = (height / scanned.height) * image.height;
      return inside && (face.chin.y - face.foreheadTop.y) / itemHeight >= MIN_FACE_HEIGHT;
    })
    .sort((a, b) => b.width * b.height - a.width * a.height)
    .map((item) => item.quad);
}
