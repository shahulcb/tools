import type { FaceGeometry } from "@/features/passport-photo-creator/geometry";

const WASM_PATH = "/vendor/mediapipe";

// Indices in MediaPipe's face mesh.
const FOREHEAD_TOP = 10;
const CHIN = 152;
const OUTER_EYE_A = 33;
const OUTER_EYE_B = 263;
const INNER_EYE_A = 133;
const INNER_EYE_B = 362;

async function fileset() {
  const { FilesetResolver } = await import("@mediapipe/tasks-vision");
  return FilesetResolver.forVisionTasks(WASM_PATH);
}

type Landmarker = import("@mediapipe/tasks-vision").FaceLandmarker;
let landmarker: Promise<Landmarker> | null = null;

function getLandmarker(): Promise<Landmarker> {
  landmarker ??= (async () => {
    const { FaceLandmarker } = await import("@mediapipe/tasks-vision");
    return FaceLandmarker.createFromOptions(await fileset(), {
      baseOptions: { modelAssetPath: "/models/face_landmarker.task", delegate: "CPU" },
      runningMode: "IMAGE",
      numFaces: 2,
    });
  })().catch((error) => {
    landmarker = null;
    throw error;
  });
  return landmarker;
}

export interface FaceResult {
  face: FaceGeometry | null;
  faceCount: number;
}

/** Finds faces on this device. Nothing is sent anywhere. */
export async function detectFace(canvas: HTMLCanvasElement): Promise<FaceResult> {
  const { faceLandmarks } = (await getLandmarker()).detect(canvas);
  if (faceLandmarks.length === 0) return { face: null, faceCount: 0 };

  // With two faces, use the larger, since the applicant is normally closest to the camera.
  const height = (marks: (typeof faceLandmarks)[number]) => marks[CHIN].y - marks[FOREHEAD_TOP].y;
  const marks = faceLandmarks.reduce((largest, next) => (height(next) > height(largest) ? next : largest));
  const point = (index: number) => ({ x: marks[index].x * canvas.width, y: marks[index].y * canvas.height });
  const middle = (a: number, b: number) => {
    const first = point(a);
    const second = point(b);
    return { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 };
  };
  const eyeA = middle(OUTER_EYE_A, INNER_EYE_A);
  const eyeB = middle(OUTER_EYE_B, INNER_EYE_B);
  return {
    faceCount: faceLandmarks.length,
    face: {
      leftEye: eyeA.x <= eyeB.x ? eyeA : eyeB,
      rightEye: eyeA.x <= eyeB.x ? eyeB : eyeA,
      chin: point(CHIN),
      foreheadTop: point(FOREHEAD_TOP),
    },
  };
}

type Segmenter = import("@mediapipe/tasks-vision").ImageSegmenter;
let segmenter: Promise<Segmenter> | null = null;

/** The quick option: a very small model. Returns how likely each pixel is to be the person, from 0 to 1. */
export async function quickPersonMask(canvas: HTMLCanvasElement) {
  segmenter ??= (async () => {
    const { ImageSegmenter } = await import("@mediapipe/tasks-vision");
    return ImageSegmenter.createFromOptions(await fileset(), {
      baseOptions: { modelAssetPath: "/models/selfie_segmenter.tflite", delegate: "CPU" },
      runningMode: "IMAGE",
      outputConfidenceMasks: true,
      outputCategoryMask: false,
    });
  })().catch((error) => {
    segmenter = null;
    throw error;
  });
  const result = (await segmenter).segment(canvas);
  const masks = result.confidenceMasks ?? [];
  // With one mask it's the person. With several, the person is last.
  const mask = masks[masks.length - 1];
  if (!mask) throw new Error("No mask returned");
  const output = { alpha: mask.getAsFloat32Array().slice(), width: mask.width, height: mask.height };
  masks.forEach((item) => item.close());
  return output;
}
