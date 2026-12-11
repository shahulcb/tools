import type { Point } from "@/lib/image/quad";

/** Key face positions in source-image pixels. */
export interface FaceGeometry {
  leftEye: Point;
  rightEye: Point;
  chin: Point;
  /** Highest point the face model marks. It sits on the upper forehead, well below the top of the head. */
  foreheadTop: Point;
  /** The measured top of the head, including hair, when it could be found. */
  crown?: Point;
}

/**
 * How the source maps to the photo: source point (cx, cy) lands at the photo's centre,
 * `scale` is millimetres of photo per source pixel, and `rotation` is in radians.
 */
export interface Framing {
  cx: number;
  cy: number;
  scale: number;
  rotation: number;
}

export interface PhotoSize {
  widthMm: number;
  heightMm: number;
  headMm: { min: number; max: number } | null;
}

/** When the top of the head can't be measured, it's estimated this fraction of the face height above the forehead point. */
const CROWN_EXTENSION = 0.35;
/** A measured top of head outside this range, as a fraction of face height above the forehead point, is a bad reading. */
const CROWN_RANGE = { min: 0.08, max: 0.9 };
/** Head height to aim for when the authority gives no figure. */
const DEFAULT_HEAD_FRACTION = 0.65;
/** How much of the space left over by the head goes above it. A little less than half looks centred. */
const SPACE_ABOVE = 0.45;
/** The eye line sits about this far down the head, from the crown. */
const EYE_LINE_FRACTION = 0.46;

export function crownOf({ crown, foreheadTop, chin }: FaceGeometry): Point {
  if (crown) return crown;
  return {
    x: foreheadTop.x + (foreheadTop.x - chin.x) * CROWN_EXTENSION,
    y: foreheadTop.y + (foreheadTop.y - chin.y) * CROWN_EXTENSION,
  };
}

function targetHeadMm({ heightMm, headMm }: PhotoSize) {
  return headMm ? (headMm.min + headMm.max) / 2 : heightMm * DEFAULT_HEAD_FRACTION;
}

function topMarginMm(size: PhotoSize, headHeight: number) {
  return Math.max(0, size.heightMm - headHeight) * SPACE_ABOVE;
}

/** Levels the eyes, sizes the head to the target, and centres it. */
export function autoFrame(face: FaceGeometry, size: PhotoSize): Framing {
  const angle = Math.atan2(face.rightEye.y - face.leftEye.y, face.rightEye.x - face.leftEye.x);
  const down = { x: -Math.sin(angle), y: Math.cos(angle) };
  const crown = crownOf(face);
  const headPixels = (face.chin.x - crown.x) * down.x + (face.chin.y - crown.y) * down.y;
  const headTarget = targetHeadMm(size);
  const scale = headTarget / Math.max(1, headPixels);

  const eyes = { x: (face.leftEye.x + face.rightEye.x) / 2, y: (face.leftEye.y + face.rightEye.y) / 2 };
  const crownAlongDown = (crown.x - eyes.x) * down.x + (crown.y - eyes.y) * down.y;
  const shift = crownAlongDown - (topMarginMm(size, headTarget) - size.heightMm / 2) / scale;
  return { cx: eyes.x + down.x * shift, cy: eyes.y + down.y * shift, scale, rotation: -angle };
}

/** Fits the whole source inside the photo's bounds at cover scale, for when no face is found. */
export function coverFrame(imageWidth: number, imageHeight: number, size: PhotoSize): Framing {
  return {
    cx: imageWidth / 2,
    cy: imageHeight / 2,
    scale: Math.max(size.widthMm / imageWidth, size.heightMm / imageHeight),
    rotation: 0,
  };
}

/** Where a source point lands on the photo, in mm from its top-left. */
export function toPhoto(point: Point, framing: Framing, size: PhotoSize): Point {
  const dx = (point.x - framing.cx) * framing.scale;
  const dy = (point.y - framing.cy) * framing.scale;
  const cos = Math.cos(framing.rotation);
  const sin = Math.sin(framing.rotation);
  return { x: dx * cos - dy * sin + size.widthMm / 2, y: dx * sin + dy * cos + size.heightMm / 2 };
}

/** The inverse of toPhoto, from mm on the photo to source pixels. */
export function toSource(point: Point, framing: Framing, size: PhotoSize): Point {
  const x = (point.x - size.widthMm / 2) / framing.scale;
  const y = (point.y - size.heightMm / 2) / framing.scale;
  const cos = Math.cos(framing.rotation);
  const sin = Math.sin(framing.rotation);
  return { x: x * cos + y * sin + framing.cx, y: -x * sin + y * cos + framing.cy };
}

/** Moves the picture by a distance in mm on the photo. */
export function panFraming(framing: Framing, dxMm: number, dyMm: number): Framing {
  const cos = Math.cos(framing.rotation);
  const sin = Math.sin(framing.rotation);
  const x = dxMm / framing.scale;
  const y = dyMm / framing.scale;
  return { ...framing, cx: framing.cx - (x * cos + y * sin), cy: framing.cy - (-x * sin + y * cos) };
}

export interface HeadCheck {
  headMm: number;
  /** Null when the authority gives no head size to check against. */
  meetsSize: boolean | null;
  fullyInFrame: boolean;
  centred: boolean;
}

const CENTRE_TOLERANCE = 0.08;

/** Estimates how the current framing compares with the rules. */
export function checkHead(face: FaceGeometry, framing: Framing, size: PhotoSize): HeadCheck {
  const crown = toPhoto(crownOf(face), framing, size);
  const chin = toPhoto(face.chin, framing, size);
  const headMm = Math.hypot(chin.x - crown.x, chin.y - crown.y);
  const headX = (crown.x + chin.x) / 2;
  return {
    headMm,
    meetsSize: size.headMm ? headMm >= size.headMm.min && headMm <= size.headMm.max : null,
    fullyInFrame: crown.y >= 0 && chin.y <= size.heightMm,
    centred: Math.abs(headX - size.widthMm / 2) <= size.widthMm * CENTRE_TOLERANCE,
  };
}

/** Lines and ovals for the on-photo guide, in mm. */
export function guideGeometry(size: PhotoSize) {
  const target = targetHeadMm(size);
  const top = topMarginMm(size, target);
  const centreY = top + target / 2;
  const oval = (height: number) => ({ cx: size.widthMm / 2, cy: centreY, ry: height / 2, rx: height * 0.37 });
  return {
    outer: oval(size.headMm?.max ?? target),
    inner: size.headMm ? oval(size.headMm.min) : null,
    eyeLineY: top + target * EYE_LINE_FRACTION,
    centreX: size.widthMm / 2,
  };
}

/** How likely each pixel is to be the person, from 0 to 1, for a region of the source. */
export interface PersonMap {
  alpha: Float32Array;
  width: number;
  height: number;
  rect: { x: number; y: number; width: number; height: number };
}

const PERSON_THRESHOLD = 0.5;
/** Lines scanned, as fractions of face height either side of the centre, so a parting in the hair doesn't end the search. */
const SCAN_OFFSETS = [-0.2, -0.1, 0, 0.1, 0.2];
/** Gaps smaller than this fraction of face height are stray hairs, not the end of the head. */
const MAX_GAP = 0.04;

/**
 * Measures the top of the head by walking up from the forehead until the person ends.
 * Returns null when the reading isn't believable, so the caller can fall back to an estimate.
 */
export function findCrown(face: FaceGeometry, map: PersonMap): Point | null {
  const faceHeight = Math.hypot(face.chin.x - face.foreheadTop.x, face.chin.y - face.foreheadTop.y);
  if (faceHeight < 1) return null;
  const up = { x: (face.foreheadTop.x - face.chin.x) / faceHeight, y: (face.foreheadTop.y - face.chin.y) / faceHeight };
  const across = { x: -up.y, y: up.x };
  const isPerson = (x: number, y: number) => {
    const column = Math.floor(((x - map.rect.x) / map.rect.width) * map.width);
    const row = Math.floor(((y - map.rect.y) / map.rect.height) * map.height);
    if (column < 0 || row < 0 || column >= map.width || row >= map.height) return false;
    return map.alpha[row * map.width + column] >= PERSON_THRESHOLD;
  };

  const step = Math.max(1, faceHeight / 200);
  const longestGap = faceHeight * MAX_GAP;
  let furthest = 0;
  for (const offset of SCAN_OFFSETS) {
    const startX = face.foreheadTop.x + across.x * offset * faceHeight;
    const startY = face.foreheadTop.y + across.y * offset * faceHeight;
    let lastPerson = 0;
    for (let distance = 0; distance <= faceHeight * CROWN_RANGE.max + step; distance += step) {
      if (isPerson(startX + up.x * distance, startY + up.y * distance)) lastPerson = distance;
      else if (distance - lastPerson > longestGap) break;
    }
    furthest = Math.max(furthest, lastPerson);
  }
  if (furthest < faceHeight * CROWN_RANGE.min || furthest > faceHeight * CROWN_RANGE.max) return null;
  return { x: face.foreheadTop.x + up.x * furthest, y: face.foreheadTop.y + up.y * furthest };
}

/** Zooms and shifts a framing so the photo is filled by the picture, with no empty border, even when it is tilted. */
export function keepInside(framing: Framing, imageWidth: number, imageHeight: number, size: PhotoSize): Framing {
  const cos = Math.abs(Math.cos(framing.rotation));
  const sin = Math.abs(Math.sin(framing.rotation));
  // The tilted photo frame must fit inside the picture, so it needs this much of the picture's width and height.
  const needWidth = size.widthMm * cos + size.heightMm * sin;
  const needHeight = size.widthMm * sin + size.heightMm * cos;
  const scale = Math.max(framing.scale, needWidth / imageWidth, needHeight / imageHeight);
  const clamp = (value: number, half: number, length: number) => Math.min(length - half, Math.max(half, value));
  return {
    ...framing,
    scale,
    cx: clamp(framing.cx, needWidth / scale / 2, imageWidth),
    cy: clamp(framing.cy, needHeight / scale / 2, imageHeight),
  };
}

/** The middle of the face, where a face detector's box is centred: halfway from the forehead point to the chin. */
export function faceCentre({ foreheadTop, chin }: FaceGeometry): Point {
  return { x: (foreheadTop.x + chin.x) / 2, y: (foreheadTop.y + chin.y) / 2 };
}

/** Moves the picture so the face is centred sideways at `x` and the top of the head is `y` from the photo's top, both in mm. */
export function placeHead(framing: Framing, face: FaceGeometry, size: PhotoSize, target: { x: number; y: number }): Framing {
  const across = toPhoto(faceCentre(face), framing, size);
  const crown = toPhoto(crownOf(face), framing, size);
  return panFraming(framing, target.x - across.x, target.y - crown.y);
}
