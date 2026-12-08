import { quickPersonMask } from "@/lib/vision/face";
import { findCrown, type FaceGeometry } from "./geometry";
import { cropCanvas } from "./render";

/** The face model stops at the forehead, so the person cut-out is used to find the real top of the head. */
export async function withMeasuredCrown(canvas: HTMLCanvasElement, face: FaceGeometry): Promise<FaceGeometry> {
  try {
    const faceHeight = Math.hypot(face.chin.x - face.foreheadTop.x, face.chin.y - face.foreheadTop.y);
    const centreX = (face.chin.x + face.foreheadTop.x) / 2;
    const left = Math.max(0, Math.floor(centreX - faceHeight * 1.5));
    const top = Math.max(0, Math.floor(face.foreheadTop.y - faceHeight * 1.2));
    const rect = {
      x: left,
      y: top,
      width: Math.max(1, Math.min(canvas.width, Math.ceil(centreX + faceHeight * 1.5)) - left),
      height: Math.max(1, Math.min(canvas.height, Math.ceil(face.chin.y + faceHeight * 0.5)) - top),
    };
    const crown = findCrown(face, { ...(await quickPersonMask(cropCanvas(canvas, rect))), rect });
    return crown ? { ...face, crown } : face;
  } catch {
    return face;
  }
}
